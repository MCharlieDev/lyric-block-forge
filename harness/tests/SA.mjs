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

/** 等启动恢复弹窗出现，并点指定按钮：'ok' = 恢复，'cancel' = 重新开始。 */
async function answerRestore(cdp, which, timeoutMs = 8000) {
  const clicked = await waitFor(
    cdp,
    `(function () {
      var el = document.querySelector('[data-confirm-dialog]')
      if (!el || el.getAttribute('aria-label') !== '恢复上次的工程？') return null
      var btn = el.querySelector('[data-confirm-${which}]')
      if (!btn) return null
      btn.click()
      return true
    })()`,
    timeoutMs,
  )
  if (!clicked) {
    const idb = await readSessionSummary(cdp)
    const auto = await ev(cdp, '__lrc.settings().sessionRestoreAuto')
    const dialogs = await ev(
      cdp,
      `Array.prototype.map.call(document.querySelectorAll('[data-confirm-dialog]'), function (el) { return el.getAttribute('aria-label') })`,
    )
    throw new Error(`启动恢复弹窗未出现（idb=${J(idb)} auto=${J(auto)} dialogs=${J(dialogs)}）`)
  }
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
  await answerRestore(cdp, 'ok')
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
    await answerRestore(cdp, 'ok')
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
  await answerRestore(cdp, 'ok')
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
  await answerRestore(cdp, 'ok')
  const precision = await waitFor(cdp, `(__lrc.settings().timestampPrecisionMs === 10) ? 10 : null`)
  assert(
    checks,
    'SA.e 设置恢复：刷新后时间戳精度仍是改后的值',
    precision === 10,
    `got=${J(precision)}`,
  )

  // ---- SA.f 重新开始：清掉会话，回到初始文档；再次刷新不再询问 ----
  await reload(cdp)
  await answerRestore(cdp, 'cancel')
  const discarded = await waitFor(
    cdp,
    `(__lrc.state().audioAsset === null && __lrc.ids().length === ${lineCount})
      ? { lines: __lrc.ids().length, audio: __lrc.state().audioAsset }
      : null`,
    8000,
  )
  const idbAfterDiscard = await readSessionSummary(cdp)
  await reload(cdp)
  await sleep(1200)
  const dialogAfterF = await ev(
    cdp,
    `document.querySelector('[data-confirm-dialog]') ? true : null`,
  )
  const linesAfterF = await ev(cdp, '__lrc.ids().length')
  assert(
    checks,
    'SA.f 重新开始：清掉会话回到初始文档，再次刷新不再询问',
    discarded !== null &&
      idbAfterDiscard === null &&
      dialogAfterF === null &&
      linesAfterF === lineCount,
    `discard=${J(discarded)} idb=${J(idbAfterDiscard)} dialog=${J(dialogAfterF)} lines=${linesAfterF} want=${lineCount}`,
  )

  // ---- SA.g 勾选「以后自动恢复」：确认后写设置，再刷新静默恢复 ----
  // 「重新开始」后的页面是重新生成的 demo 文档，行 id 已变，必须重新取
  const idG = (await ev(cdp, '__lrc.ids()'))[0]
  await ev(cdp, `__lrc.store.getState().stampLine(${J(idG)}, 34560)`)
  const timeG = (await ev(cdp, `__lrc.times(${J(idG)})`))[0]
  const logG = await ev(cdp, '__lrc.logLen()')
  await sleep(950)

  await reload(cdp)
  const checkedG = await waitFor(
    cdp,
    `(function () {
      var box = document.querySelector('[data-confirm-dialog] [data-confirm-dont-ask]')
      if (!box) return null
      if (!box.checked) box.click()
      return box.checked ? true : null
    })()`,
    8000,
  )
  await answerRestore(cdp, 'ok')
  const autoRestored = await waitFor(
    cdp,
    `(__lrc.settings().sessionRestoreAuto === true && __lrc.logLen() === ${logG} && __lrc.times(${J(idG)})[0] === ${timeG})
      ? { lines: __lrc.ids().length, time: __lrc.times(${J(idG)})[0], logLen: __lrc.logLen(), auto: __lrc.settings().sessionRestoreAuto }
      : null`,
    8000,
  )

  await reload(cdp)
  const silent = await waitFor(
    cdp,
    `(document.querySelector('[data-confirm-dialog]') === null && __lrc.logLen() === ${logG} && __lrc.times(${J(idG)})[0] === ${timeG})
      ? { lines: __lrc.ids().length, logLen: __lrc.logLen() }
      : null`,
    8000,
  )
  assert(
    checks,
    'SA.g 勾选「以后自动恢复」：确认后写设置，再次刷新静默恢复且不询问',
    checkedG === true && autoRestored !== null && silent !== null && silent.lines === lineCount,
    `checked=${J(checkedG)} auto=${J(autoRestored)} silent=${J(silent)} want=${lineCount}/${timeG}/${logG}`,
  )

  // SA.g 把开关写成了 true；先关掉，后面 SA.i / SA.j 才能看到询问弹窗
  await ev(cdp, `__lrc.updateSettings({ sessionRestoreAuto: false })`)
  await sleep(950)

  // ---- SA.h 音频体积阈值：纯函数边界直接断言 ----
  const boundary = await ev(
    cdp,
    `(async function () {
      var es = performance.getEntriesByType('resource')
      var url = null
      for (var i = 0; i < es.length; i++) {
        if (es[i].name.indexOf('/persistence/sessionStore.ts') >= 0) { url = es[i].name; break }
      }
      if (!url) return null
      var mod = await import(url)
      var limit = 40 * 1024 * 1024
      return {
        max: mod.AUDIO_STORE_MAX_BYTES,
        atLimit: mod.shouldStoreAudio(limit),
        overLimit: mod.shouldStoreAudio(limit + 1),
      }
    })()`,
  )
  assert(
    checks,
    'SA.h 音频体积阈值：40MB 整可落库，多 1 字节即拒绝',
    boundary !== null &&
      boundary.max === 40 * 1024 * 1024 &&
      boundary.atLimit === true &&
      boundary.overLimit === false,
    `boundary=${J(boundary)}`,
  )

  // ---- SA.i 超限会话：只存元数据，刷新后歌词恢复、音频不加载、出现提示 ----
  const idI = (await ev(cdp, '__lrc.ids()'))[0]
  await ev(cdp, `__lrc.store.getState().stampLine(${J(idI)}, 41230)`)
  // 挂一个 41MB 的假资产：保存器应跳过 blob，并把 storedAudio 记为 false
  await ev(
    cdp,
    `__lrc.store.getState().attachAudio({
      id: 'oversize-audio',
      source: { kind: 'object-url', uri: 'blob:fake-oversize', name: 'huge.wav', mimeType: 'audio/wav', sizeBytes: 41 * 1024 * 1024 },
      durationMs: 60000, sampleRate: 44100, channelCount: 2,
      waveformCacheKey: null, fingerprint: null, analysis: null,
    })`,
  )
  const timeI = (await ev(cdp, `__lrc.times(${J(idI)})`))[0]
  const logI = await ev(cdp, '__lrc.logLen()')
  await sleep(950)
  const summaryI = await readSessionSummary(cdp)
  await reload(cdp)
  await answerRestore(cdp, 'ok')
  const oversize = await waitFor(
    cdp,
    `(function () {
      var hint = document.querySelector('[data-audio-oversize-hint]')
      if (!hint || hint.getClientRects().length === 0) return null
      if (__lrc.state().audioAsset !== null) return null
      if (__lrc.times(${J(idI)})[0] !== ${timeI}) return null
      if (__lrc.logLen() !== ${logI}) return null
      return { lines: __lrc.ids().length, time: __lrc.times(${J(idI)})[0], logLen: __lrc.logLen(), audio: __lrc.state().audioAsset }
    })()`,
    8000,
  )
  assert(
    checks,
    'SA.i 超限音频：只存元数据，刷新后歌词恢复、音频不加载且有提示',
    summaryI !== null &&
      summaryI.audio !== null &&
      summaryI.audio.storedAudio === false &&
      oversize !== null &&
      oversize.lines === lineCount,
    `summary=${J(summaryI)} oversize=${J(oversize)} want=${lineCount}/${timeI}/${logI}`,
  )

  // ---- SA.j 恢复弹窗默认焦点：落在「恢复」而非「重新开始」 ----
  await reload(cdp)
  const focusedJ = await waitFor(
    cdp,
    `(function () {
      var ok = document.querySelector('[data-confirm-dialog][aria-label="恢复上次的工程？"] [data-confirm-ok]')
      if (!ok) return null
      return document.activeElement === ok ? true : null
    })()`,
    8000,
  )
  const focusStyleJ = await ev(
    cdp,
    `(function () {
      var ok = document.querySelector('[data-confirm-dialog][aria-label="恢复上次的工程？"] [data-confirm-ok]')
      if (!ok) return null
      var s = getComputedStyle(ok)
      return { outlineStyle: s.outlineStyle, focusVisible: ok.matches(':focus-visible') }
    })()`,
  )
  await answerRestore(cdp, 'ok')
  assert(
    checks,
    'SA.j 恢复弹窗默认焦点：落在「恢复」且焦点可见',
    focusedJ === true &&
      focusStyleJ !== null &&
      (focusStyleJ.focusVisible === true || focusStyleJ.outlineStyle !== 'none'),
    `focused=${J(focusedJ)} style=${J(focusStyleJ)}`,
  )

  // 收尾：把精度与启动开关恢复默认。设置经 localStorage 跨 run 残留（本组常被单跑），
  // 不恢复会让下一轮 X 组「默认 timestampPrecisionMs=1」读到 10，或让本轮 SA.b 直接静默恢复。
  await ev(cdp, `__lrc.updateSettings({ timestampPrecisionMs: 1, sessionRestoreAuto: false })`)
  await sleep(150)
}
