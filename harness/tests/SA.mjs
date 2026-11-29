// harness/tests/SA.mjs — 会话持久化：自动保存 / 刷新恢复 / 音频与设置
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, waitReady } from '../lib/app.mjs'
import { setupAudio, waitAudioReady } from '../lib/audio.mjs'

/** 直接从 IndexedDB 读会话摘要（不经过应用代码，避免自证）。 */
function readSessionSummary(cdp) {
  return ev(
    cdp,
    `new Promise(function (resolve) {
      try {
        var request = indexedDB.open('lrc-editor')
        request.onerror = function () { resolve(null) }
        request.onsuccess = function () {
          var db = request.result
          try {
            var tx = db.transaction('session', 'readonly')
            var get = tx.objectStore('session').get('current')
            get.onsuccess = function () {
              var record = get.result
              if (!record) { resolve(null); return }
              resolve({
                lines: record.document.lines.length,
                logLen: record.log.entries.length,
                savedAt: record.savedAt,
                audio: record.audio,
                firstId: record.document.lines.length ? record.document.lines[0].id : null,
              })
            }
            get.onerror = function () { resolve(null) }
          } catch (e) { resolve(null) }
        }
      } catch (e) { resolve(null) }
    })`,
  )
}

/** 刷新页面并等应用重新就绪（hydration 另行轮询）。 */
async function reload(cdp) {
  const loaded = cdp.waitEvent('Page.loadEventFired').catch(() => {})
  await cdp.send('Page.reload', { ignoreCache: false })
  await loaded
  await waitReady(cdp)
}

/** 轮询页面表达式直到返回 truthy；超时返回 null。 */
async function waitFor(cdp, expression, timeoutMs = 5000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await ev(cdp, expression)
      if (value) return value
    } catch {
      // 页面切换中，继续等
    }
    await sleep(50)
  }
  return null
}

// SA. 会话持久化
export default async function testSA(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const id0 = ids[0]
  const lineCount = ids.length

  // ---- SA.a 写入：打一行轴 → 等 debounce → 直接读 IDB ----
  await ev(cdp, `__lrc.store.getState().stampLine(${J(id0)}, 33330)`)
  const memory = await ev(
    cdp,
    `({ lines: __lrc.state().document.lines.length, logLen: __lrc.logLen(), time: __lrc.times(${J(id0)})[0] })`,
  )
  await sleep(950)
  const saved = await readSessionSummary(cdp)
  assert(
    checks,
    'SA.a 自动保存：IDB 里的文档行数与日志条数和内存一致',
    saved !== null && saved.lines === memory.lines && saved.logLen === memory.logLen,
    `idb=${J(saved)} mem=${J(memory)}`,
  )

  // ---- SA.b 刷新恢复：行数 / 首行时间 / 日志 / 选择 ----
  await reload(cdp)
  const restored = await waitFor(
    cdp,
    `(__lrc.logLen() === ${memory.logLen} && __lrc.times(${J(id0)})[0] === ${memory.time})
      ? { lines: __lrc.ids().length, times: __lrc.times(${J(id0)}), logLen: __lrc.logLen(), sel: __lrc.sel() }
      : null`,
  )
  assert(
    checks,
    'SA.b 刷新恢复：行数、首行时间、日志条数与刷新前一致，选择为空',
    restored !== null &&
      restored.lines === lineCount &&
      eq(restored.times, [memory.time]) &&
      restored.logLen === memory.logLen &&
      restored.sel.lineIds.length === 0,
    `restored=${J(restored)} wantLines=${lineCount} wantTime=${memory.time} wantLog=${memory.logLen}`,
  )

  // ---- SA.c 音频恢复：时长 / object-url / 波形 ----
  let durationBefore = 0
  let audioBefore = null
  try {
    durationBefore = await setupAudio(cdp)
    await sleep(950)
    audioBefore = await ev(
      cdp,
      `__lrc.state().audioAsset ? { id: __lrc.state().audioAsset.id, duration: __lrc.state().audioAsset.durationMs } : null`,
    )
    await reload(cdp)
    await waitAudioReady(cdp)
  } catch (error) {
    assert(checks, 'SA.c 音频恢复：导入 / 刷新后音频可用', false, String(error))
  }
  const audioAfter = await ev(
    cdp,
    `__lrc.state().audioAsset
      ? { id: __lrc.state().audioAsset.id, duration: __lrc.state().audioAsset.durationMs, kind: __lrc.state().audioAsset.source.kind }
      : null`,
  )
  const peakState = await ev(cdp, '__lrc.peakState()')
  const peaks = await ev(cdp, `__lrc.peaks(0, ${durationBefore > 0 ? durationBefore : 60000}, 200)`)
  assert(
    checks,
    'SA.c 音频恢复：时长一致、来源重建为 object-url、波形可绘制',
    audioBefore !== null &&
      audioAfter !== null &&
      audioAfter.id === audioBefore.id &&
      audioAfter.duration === audioBefore.duration &&
      audioAfter.kind === 'object-url' &&
      peakState === 'ready' &&
      typeof peaks === 'string' &&
      peaks.indexOf('ok:') === 0,
    `before=${J(audioBefore)} after=${J(audioAfter)} peak=${J(peakState)} peaks=${J(peaks)}`,
  )

  // ---- SA.d 立即落盘：改一行 → 立刻派发 hidden → 不等待 debounce → reload ----
  const timeBefore = (await ev(cdp, `__lrc.times(${J(id0)})`))[0]
  await ev(cdp, `__lrc.store.getState().nudgeLine(${J(id0)}, 1000)`)
  const timeAfter = timeBefore + 1000
  await ev(
    cdp,
    `(function () {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: function () { return 'hidden' } })
      document.dispatchEvent(new Event('visibilitychange'))
      return true
    })()`,
  )
  await sleep(200)
  await reload(cdp)
  const flushed = await waitFor(
    cdp,
    `(__lrc.times(${J(id0)})[0] === ${timeAfter}) ? __lrc.times(${J(id0)}) : null`,
  )
  assert(
    checks,
    'SA.d 立即落盘：visibilitychange(hidden) 后不等 debounce，刷新改动仍在',
    flushed !== null && flushed[0] === timeAfter,
    `got=${J(flushed)} want=${timeAfter}`,
  )

  // ---- SA.e 设置恢复：改时间戳精度 → 等 debounce → reload ----
  await ev(cdp, `__lrc.updateSettings({ timestampPrecisionMs: 10 })`)
  await sleep(950)
  await reload(cdp)
  const precision = await waitFor(cdp, `(__lrc.settings().timestampPrecisionMs === 10) ? 10 : null`)
  assert(
    checks,
    'SA.e 设置恢复：刷新后时间戳精度仍是改后的值',
    precision === 10,
    `got=${J(precision)}`,
  )

  // 收尾：把精度恢复默认。设置经 localStorage 跨 run 残留（本组常被单跑），
  // 不恢复会让下一轮 X 组「默认 timestampPrecisionMs=1」读到 10。
  await ev(cdp, `__lrc.updateSettings({ timestampPrecisionMs: 1 })`)
  await sleep(150)
}
