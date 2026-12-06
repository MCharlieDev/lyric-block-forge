// harness/tests/SB.mjs — 工程文件（.lrcproj）导出 / 导入：顶栏菜单入口与整包替换
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, reset } from '../lib/app.mjs'
import { WAV_PATH, ensureSilenceWav, setupAudio, waitAudioReady } from '../lib/audio.mjs'

/** 导出拦截桩：截获 Blob，同时阻止真实下载，断言完必须由 `__sbRestore()` 还原。 */
const EXPORT_STUB = `(function () {
  var cap = { blobs: [], clicks: 0 }
  var origCreate = URL.createObjectURL
  var origRevoke = URL.revokeObjectURL
  var origClick = HTMLAnchorElement.prototype.click
  URL.createObjectURL = function (blob) { cap.blobs.push(blob); return 'blob:sb-' + cap.blobs.length }
  URL.revokeObjectURL = function () {}
  HTMLAnchorElement.prototype.click = function () { cap.clicks += 1 }
  window.__sbCap = cap
  window.__sbRestore = function () {
    URL.createObjectURL = origCreate
    URL.revokeObjectURL = origRevoke
    HTMLAnchorElement.prototype.click = origClick
  }
  return true
})()`

/** 轮询页面表达式直到返回 truthy；超时返回 null。 */
async function waitFor(cdp, expression, timeoutMs = 6000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await ev(cdp, expression)
      if (value) return value
    } catch {
      // 页面导航 / 上下文切换中，继续等
    }
    await sleep(60)
  }
  return null
}

/** 等导出 Blob 被截获并读出文本。 */
async function readExportedText(cdp) {
  const captured = await waitFor(
    cdp,
    `window.__sbCap && window.__sbCap.blobs.length ? window.__sbCap.blobs.length : 0`,
    20000,
  )
  if (!captured) throw new Error('未截获导出的 Blob')
  return ev(cdp, 'window.__sbCap.blobs[0].text()')
}

/** 点开顶栏导出菜单（按钮是纯图标，只能按 data-* 契约定位）。 */
async function openExportMenu(cdp) {
  await ev(cdp, `document.querySelector('[data-topbar-export]').click()`)
  await sleep(120)
}

/** 把「导出时包含音频」对到指定状态（受控复选框，只能靠点击切换）。 */
async function setIncludeAudio(cdp, want) {
  const state = await ev(
    cdp,
    `(function () {
      var el = document.querySelector('[data-topbar-include-audio]')
      if (!el) return null
      if (el.checked !== ${want ? 'true' : 'false'}) el.click()
      return el.checked
    })()`,
  )
  await sleep(60)
  return state === want
}

/** 写一个临时工程文件，供 CDP 塞进隐藏 input。 */
function writeProject(name, text) {
  const dir = path.join(os.tmpdir(), 'lrc-cdp')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name)
  fs.writeFileSync(file, text, 'utf8')
  return file
}

/** 把文件塞进 `[data-project-file-input]`，随后手动补派发 change（幂等）。 */
async function setProjectInput(cdp, file) {
  const doc = await cdp.send('DOM.getDocument', { depth: -1 })
  const found = await cdp.send('DOM.querySelector', {
    nodeId: doc.root.nodeId,
    selector: '[data-project-file-input]',
  })
  if (!found || !found.nodeId) throw new Error('工程文件 input 未找到')
  await cdp.send('DOM.setFileInputFiles', { files: [file], nodeId: found.nodeId })
  await ev(
    cdp,
    `(function () {
      var el = document.querySelector('[data-project-file-input]')
      if (!el) return false
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    })()`,
  )
}

/** 等确认弹窗出现并点确认。`checks` 只由首个调用点传入：弹窗按钮间距只锁一次。 */
async function confirmProjectImport(cdp, timeoutMs = 8000, checks = null) {
  const opened = await waitFor(cdp, `document.querySelector('[data-confirm-ok]') ? 1 : 0`, timeoutMs)
  if (!opened) throw new Error('导入确认弹窗未出现')
  if (checks !== null) {
    // SB.confirm-gap：取消右边界 → 确认左边界 = 16px（±1），锁住 ConfirmDialog 按钮间距
    const confirmGap = await ev(
      cdp,
      `(function(){
         var cancel = document.querySelector('[data-confirm-cancel]');
         var ok = document.querySelector('[data-confirm-ok]');
         if (cancel === null || ok === null) return null;
         var c = cancel.getBoundingClientRect();
         var o = ok.getBoundingClientRect();
         return { gap: o.left - c.right, cancelRight: c.right, okLeft: o.left };
       })()`,
    )
    assert(
      checks,
      'SB.confirm-gap 取消右边界 → 确认左边界 = 16px（15~17）',
      confirmGap !== null && confirmGap.gap >= 15 && confirmGap.gap <= 17,
      J(confirmGap),
    )
  }
  await ev(cdp, `document.querySelector('[data-confirm-ok]').click()`)
}

// SB. 工程文件导出 / 导入
export default async function testSB(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const lineCount = ids.length
  const id0 = ids[0]
  const id3 = ids[3]

  // ---- SB.a 导出（不含音频）：菜单两项 + JSON 与内存一致 ----
  await ev(cdp, `__lrc.store.getState().stampLine(${J(id0)}, 33330)`)
  const mem = await ev(
    cdp,
    `({ lines: __lrc.state().document.lines.length, logLen: __lrc.logLen() })`,
  )

  await ev(cdp, EXPORT_STUB)
  let menu = null
  let textA = ''
  try {
    await openExportMenu(cdp)
    menu = await ev(
      cdp,
      `({
        lrc: !!document.querySelector('[data-topbar-export-lrc]'),
        project: !!document.querySelector('[data-topbar-export-project]'),
        audio: !!document.querySelector('[data-topbar-include-audio]'),
      })`,
    )
    await setIncludeAudio(cdp, false)
    const clicked = await ev(
      cdp,
      `(function () {
        var el = document.querySelector('[data-topbar-export-project]')
        if (!el) return false
        el.click()
        return true
      })()`,
    )
    if (!clicked) throw new Error('「导出工程文件」菜单项不可点')
    textA = await readExportedText(cdp)
  } finally {
    await ev(cdp, 'window.__sbRestore && window.__sbRestore()')
  }

  const dataA = JSON.parse(textA)
  assert(
    checks,
    'SB.a 导出工程（不含音频）：顶栏菜单两项可点，JSON 与内存一致',
    menu !== null &&
      menu.lrc &&
      menu.project &&
      menu.audio &&
      dataA.kind === 'lrc-editor-project' &&
      dataA.formatVersion === 1 &&
      Array.isArray(dataA.document.lines) &&
      dataA.document.lines.length === mem.lines &&
      dataA.log.entries.length === mem.logLen &&
      dataA.audio === null,
    `menu=${J(menu)} json=${J({
      kind: dataA.kind,
      v: dataA.formatVersion,
      lines: Array.isArray(dataA.document.lines) ? dataA.document.lines.length : null,
      log: dataA.log && dataA.log.entries ? dataA.log.entries.length : null,
      audio: dataA.audio,
    })} mem=${J(mem)}`,
  )

  // ---- SB.b 导入：改一行时间后整包替换 ----
  const docB = JSON.parse(textA)
  const entryB = docB.log.entries.find(
    (entry) =>
      entry.kind === 'manual-timestamp' &&
      entry.delta &&
      entry.delta.mode === 'absolute' &&
      Array.isArray(entry.delta.values) &&
      entry.delta.values.some((value) => value.lineId === id3 && value.wordIndex === null),
  )
  if (!entryB) throw new Error('未找到第 4 行的打轴记录')
  const valueB = entryB.delta.values.find((value) => value.lineId === id3 && value.wordIndex === null)
  // demo 日志尾部还有「全篇 +120ms」，故填 45550，回放后该行应为 45670
  valueB.timeMs = 45550
  const wantTime = 45670
  const wantLogLen = docB.log.entries.length

  const fileB = writeProject('sb-b.lrcproj', JSON.stringify(docB))
  await setProjectInput(cdp, fileB)
  await confirmProjectImport(cdp, 8000, checks)
  const importedB = await waitFor(
    cdp,
    `(__lrc.times(${J(id3)})[0] === ${wantTime})
      ? { lines: __lrc.ids().length, time: __lrc.times(${J(id3)})[0], logLen: __lrc.logLen() }
      : null`,
    8000,
  )
  assert(
    checks,
    'SB.b 导入工程：行数 / 该行时间 / 日志条数与文件一致',
    importedB !== null &&
      importedB.lines === lineCount &&
      importedB.time === wantTime &&
      importedB.logLen === wantLogLen,
    `got=${J(importedB)} wantLines=${lineCount} wantTime=${wantTime} wantLog=${wantLogLen}`,
  )

  // ---- SB.c 更高版本：拒绝并提示，当前工程不变 ----
  const docC = JSON.parse(textA)
  docC.formatVersion = 99
  const fileC = writeProject('sb-c.lrcproj', JSON.stringify(docC))
  const countBefore = await ev(cdp, '__lrc.ids().length')
  await setProjectInput(cdp, fileC)
  await confirmProjectImport(cdp)
  const toastC = await waitFor(
    cdp,
    `(function () {
      var el = document.querySelector('[role="status"]')
      return el && el.textContent && el.textContent.indexOf('更新版本') >= 0 ? el.textContent : null
    })()`,
    8000,
  )
  const countAfter = await ev(cdp, '__lrc.ids().length')
  assert(
    checks,
    'SB.c 更高版本的工程文件：拒绝导入并提示升级，当前工程不变',
    toastC !== null && countAfter === countBefore,
    `toast=${J(toastC)} before=${countBefore} after=${countAfter}`,
  )

  // ---- SB.d 含音频导出：base64 非空、sizeBytes 与真实文件一致 ----
  await setupAudio(cdp)
  ensureSilenceWav()
  const wavSize = fs.statSync(WAV_PATH).size
  const assetBefore = await ev(
    cdp,
    `__lrc.state().audioAsset
      ? { id: __lrc.state().audioAsset.id, duration: __lrc.state().audioAsset.durationMs }
      : null`,
  )

  await ev(cdp, EXPORT_STUB)
  let textD = ''
  try {
    await openExportMenu(cdp)
    const checked = await setIncludeAudio(cdp, true)
    if (checked !== true) throw new Error('「导出时包含音频」未能勾上')
    await ev(cdp, `document.querySelector('[data-topbar-export-project]').click()`)
    textD = await readExportedText(cdp)
  } finally {
    await ev(cdp, 'window.__sbRestore && window.__sbRestore()')
  }

  const dataD = JSON.parse(textD)
  const audioD = dataD.audio
  assert(
    checks,
    'SB.d 含音频导出：audio.dataBase64 非空、sizeBytes 与真实音频文件一致',
    audioD !== null &&
      typeof audioD === 'object' &&
      typeof audioD.dataBase64 === 'string' &&
      audioD.dataBase64.length > 0 &&
      audioD.sizeBytes === wavSize,
    `audio=${J(
      audioD === null
        ? null
        : {
            sizeBytes: audioD.sizeBytes,
            base64Len: typeof audioD.dataBase64 === 'string' ? audioD.dataBase64.length : null,
            durationMs: audioD.durationMs,
          },
    )} wavSize=${wavSize}`,
  )

  // ---- SB.e 清库后导入含音频工程：时长一致、音频与波形就位 ----
  const durationBefore = assetBefore === null ? null : assetBefore.duration
  await reset(cdp)
  const fileE = writeProject('sb-e.lrcproj', textD)
  await setProjectInput(cdp, fileE)
  await confirmProjectImport(cdp)
  const playbackDuration = await waitAudioReady(cdp)
  const assetAfter = await waitFor(
    cdp,
    `__lrc.state().audioAsset
      ? { id: __lrc.state().audioAsset.id, duration: __lrc.state().audioAsset.durationMs, kind: __lrc.state().audioAsset.source.kind }
      : null`,
    8000,
  )
  const peaks = await ev(cdp, `__lrc.peaks(0, ${Math.round(playbackDuration)}, 200)`)
  assert(
    checks,
    'SB.e 含音频工程导入：时长与导出前一致、音频与波形就位',
    durationBefore !== null &&
      assetAfter !== null &&
      assetAfter.duration === durationBefore &&
      assetAfter.kind === 'object-url' &&
      typeof peaks === 'string' &&
      peaks.indexOf('ok:') === 0,
    `before=${J(durationBefore)} after=${J(assetAfter)} peaks=${J(peaks)}`,
  )

  // ---- SB.f 有音频时导入不含音频工程：store 与波形区都回到未加载 ----
  const fileF = writeProject('sb-f.lrcproj', textA)
  await setProjectInput(cdp, fileF)
  await confirmProjectImport(cdp)
  const stateF = await waitFor(
    cdp,
    `(__lrc.state().audioAsset === null && document.querySelector('[data-wave-empty]'))
      ? { audio: null, waveEmpty: true }
      : null`,
    8000,
  )
  assert(
    checks,
    'SB.f 导入不含音频工程：store 音频清空、波形区回到未加载状态',
    stateF !== null,
    `got=${J(stateF)}`,
  )

  // ---- SB.g 缺少 formatVersion：按内容不完整拒绝，当前文档不变 ----
  const docG = JSON.parse(textA)
  delete docG.formatVersion
  const fileG = writeProject('sb-g.lrcproj', JSON.stringify(docG))
  const countBeforeG = await ev(cdp, '__lrc.ids().length')
  await setProjectInput(cdp, fileG)
  await confirmProjectImport(cdp)
  const toastG = await waitFor(
    cdp,
    `(function () {
      var el = document.querySelector('[role="status"]')
      return el && el.textContent && el.textContent.indexOf('内容不完整') >= 0 ? el.textContent : null
    })()`,
    8000,
  )
  const countAfterG = await ev(cdp, '__lrc.ids().length')
  assert(
    checks,
    'SB.g 缺少 formatVersion 的工程文件：按内容不完整拒绝，当前文档行数不变',
    toastG !== null && countAfterG === countBeforeG,
    `toast=${J(toastG)} before=${countBeforeG} after=${countAfterG}`,
  )
}
