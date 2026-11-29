// harness/tests/BZ.mjs — 歌词列表标题行「整体偏移」：输入框 + 移动按钮接到 moveLinesByOffset。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, keyPress, mouse } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

/** 标题行整体偏移输入框 / 移动按钮。 */
const SHIFT_INPUT = `document.querySelector('[data-line-shift-input]')`
const SHIFT_APPLY = `document.querySelector('[data-line-shift-apply]')`

/** 写入草稿并等 React 提交。 */
async function setShiftDraft(cdp, value) {
  await ev(cdp, `__lrc._setNativeValue(${SHIFT_INPUT}, ${J(value)})`)
  await sleep(50)
}

/** 点「移动」并等落盘 / toast。 */
async function clickShiftApply(cdp) {
  await ev(cdp, `${SHIFT_APPLY}.click()`)
  await sleep(80)
}

// BZ. 标题行整体偏移（输入框 + 移动按钮）
export default async function testBZ(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2] = ids

  // setup：demo 只有 l0 带文档级字级；按「真实导入文档」口径给 l1 补两个字级，
  // 凑齐「连续两行都有字级」。不能走「切分字块」：切分只把字级写进回放层，
  // `__lrc.wordTimes` 读 document.wordTimestamps 会得到空数组（断言会恒真通过）。
  const l1Time = (await ev(cdp, `__lrc.times(${J(l1)})`))[0]
  await ev(
    cdp,
    `(async function () {
      var urls = performance.getEntriesByType('resource').map(function (e) { return e.name });
      var storeUrl = urls.filter(function (n) { return n.indexOf('/stores/editorStore.ts') >= 0 })[0];
      var replayUrl = urls.filter(function (n) { return n.indexOf('/operations/replay.ts') >= 0 })[0];
      if (!storeUrl || !replayUrl) return { ok: false, reason: 'module-url-missing' };
      var storeMod = await import(storeUrl);
      var replayMod = await import(replayUrl);
      var store = storeMod.useEditorStore;
      var st = store.getState();
      var id = ${J(l1)};
      var lines = st.document.lines.map(function (line) {
        if (line.id !== id) return line;
        return Object.assign({}, line, { wordTimestamps: [
          { kind: 'word', timeMs: ${l1Time}, precisionMs: 10, range: { start: 0, end: 4 }, source: 'import', text: '我把名字' },
          { kind: 'word', timeMs: ${l1Time + 800}, precisionMs: 10, range: { start: 4, end: 10 }, source: 'import', text: '写在车窗上' },
        ] });
      });
      var nextDoc = Object.assign({}, st.document, { lines: lines });
      var replay = replayMod.replayOperations(st.log, replayMod.buildBaselineFromDocument(nextDoc));
      store.setState({ document: nextDoc, replay: replay });
      return { ok: true };
    })()`,
  )
  await sleep(60)

  // ---------- BZ.a 勾选连续两行（都有字级）→ 多选移动，字级相对间距不变 ----------
  await ev(cdp, '__lrc.clearSel()')
  await ev(cdp, `__lrc.clickLineCheckbox(${J(l0)})`)
  await ev(cdp, `__lrc.clickLineCheckbox(${J(l1)})`)
  await sleep(40)
  const nA0 = await ev(cdp, '__lrc.logLen()')
  const beforeA = await ev(
    cdp,
    `({
      t0: __lrc.times(${J(l0)}),
      t1: __lrc.times(${J(l1)}),
      w0: __lrc.wordTimes(${J(l0)}),
      w1: __lrc.wordTimes(${J(l1)}),
    })`,
  )
  await setShiftDraft(cdp, '-500')
  await clickShiftApply(cdp)
  const afterA = await ev(
    cdp,
    `({
      t0: __lrc.times(${J(l0)}),
      t1: __lrc.times(${J(l1)}),
      w0: __lrc.wordTimes(${J(l0)}),
      w1: __lrc.wordTimes(${J(l1)}),
      logLen: __lrc.logLen(),
      last: __lrc.last(),
    })`,
  )
  const shiftedBy = (before, after, delta) =>
    Array.isArray(before) && Array.isArray(after) && before.length === after.length &&
    after.every((value, index) => value === (before[index] === null ? null : before[index] + delta))
  const spacingKept = (before, after) =>
    Array.isArray(before) && Array.isArray(after) && before.length === after.length &&
    before.every((value, index) => after[index] - after[0] === value - before[0])
  assert(
    checks,
    'BZ.a 多选 -500：两行行级 / 字级各 −500、字级相对间距不变、日志「多选移动：2 行（-500ms）」',
    beforeA.w0.length === 2 && beforeA.w1.length === 2 &&
      afterA.t0[0] === beforeA.t0[0] - 500 && afterA.t1[0] === beforeA.t1[0] - 500 &&
      shiftedBy(beforeA.w0, afterA.w0, -500) && spacingKept(beforeA.w0, afterA.w0) &&
      shiftedBy(beforeA.w1, afterA.w1, -500) && spacingKept(beforeA.w1, afterA.w1) &&
      afterA.logLen === nA0 + 1 && afterA.last !== null &&
      afterA.last.kind === 'selection-offset' &&
      afterA.last.description === '多选移动：2 行（-500ms）',
    J({ beforeA, afterA }),
  )

  // ---------- BZ.b 无勾选 → toast 提示，数据 / 日志不动 ----------
  await ev(cdp, '__lrc.clearSel()')
  await sleep(30)
  const nB0 = await ev(cdp, '__lrc.logLen()')
  const beforeB = await ev(cdp, `({ t0: __lrc.times(${J(l0)}), t1: __lrc.times(${J(l1)}) })`)
  await setShiftDraft(cdp, '100')
  await clickShiftApply(cdp)
  const afterB = await ev(
    cdp,
    `({
      t0: __lrc.times(${J(l0)}),
      t1: __lrc.times(${J(l1)}),
      logLen: __lrc.logLen(),
      toast: __lrc.toastText(),
    })`,
  )
  assert(
    checks,
    'BZ.b 无勾选 → toast「请先勾选要移动的歌词行」、时间与日志不变',
    eq(afterB.t0, beforeB.t0) && eq(afterB.t1, beforeB.t1) && afterB.logLen === nB0 &&
      afterB.toast === '请先勾选要移动的歌词行',
    J({ beforeB, afterB, nB0 }),
  )

  // ---------- BZ.c 勾选集含未打轴行 → toast 拒绝，数据不变 ----------
  // l2 本来没有字级：清掉行级即为「未打轴」，保存不弹确认。
  await openLineSheet(cdp, 2)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(80)

  await ev(cdp, '__lrc.clearSel()')
  await ev(cdp, `__lrc.clickLineCheckbox(${J(l0)})`)
  await ev(cdp, `__lrc.clickLineCheckbox(${J(l2)})`)
  await sleep(40)
  const nC0 = await ev(cdp, '__lrc.logLen()')
  const beforeC = await ev(cdp, `__lrc.times(${J(l0)})`)
  await setShiftDraft(cdp, '100')
  await clickShiftApply(cdp)
  const afterC = await ev(
    cdp,
    `({ t0: __lrc.times(${J(l0)}), t2: __lrc.times(${J(l2)}), logLen: __lrc.logLen(), toast: __lrc.toastText() })`,
  )
  assert(
    checks,
    'BZ.c 含未打轴行 → toast「无法微调：所选行含未打轴行」、数据不变',
    eq(afterC.t0, beforeC) && eq(afterC.t2, []) && afterC.logLen === nC0 &&
      afterC.toast === '无法微调：所选行含未打轴行',
    J({ beforeC, afterC, nC0 }),
  )

  // ---------- BZ.d 单行 + 带逗号输入 → manual-nudge，提交后格式化为千分位 ----------
  await ev(cdp, '__lrc.clearSel()')
  await ev(cdp, `__lrc.clickLineCheckbox(${J(l0)})`)
  await sleep(40)
  const nD0 = await ev(cdp, '__lrc.logLen()')
  const beforeD = await ev(cdp, `__lrc.times(${J(l0)})`)
  await setShiftDraft(cdp, '1,250')
  await clickShiftApply(cdp)
  const afterD = await ev(
    cdp,
    `({
      t0: __lrc.times(${J(l0)}),
      logLen: __lrc.logLen(),
      last: __lrc.last(),
      draft: ${SHIFT_INPUT}.value,
    })`,
  )
  assert(
    checks,
    'BZ.d 单行 +1,250 → manual-nudge「手动微调」、输入框显示 1,250',
    afterD.t0[0] === beforeD[0] + 1250 && afterD.logLen === nD0 + 1 &&
      afterD.last !== null && afterD.last.kind === 'manual-nudge' &&
      typeof afterD.last.description === 'string' && afterD.last.description.indexOf('手动微调') >= 0 &&
      afterD.draft === '1,250',
    J({ beforeD, afterD, nD0 }),
  )

  // ---------- BZ.e 非法草稿 → 按钮 disabled、数据 / 日志不动；改回合法恢复可点 ----------
  const nE0 = await ev(cdp, '__lrc.logLen()')
  const beforeE = await ev(cdp, `__lrc.times(${J(l0)})`)
  await setShiftDraft(cdp, 'abc')
  const disabledAlpha = await ev(cdp, `${SHIFT_APPLY}.disabled`)
  await setShiftDraft(cdp, '-')
  const disabledDash = await ev(cdp, `${SHIFT_APPLY}.disabled`)
  await setShiftDraft(cdp, '100')
  const disabledValid = await ev(cdp, `${SHIFT_APPLY}.disabled`)
  const afterE = await ev(cdp, `({ t0: __lrc.times(${J(l0)}), logLen: __lrc.logLen() })`)
  assert(
    checks,
    'BZ.e 非法草稿 abc / - → 按钮 disabled、数据与日志不变；改 100 恢复可点',
    disabledAlpha === true && disabledDash === true && disabledValid === false &&
      eq(afterE.t0, beforeE) && afterE.logLen === nE0,
    J({ disabledAlpha, disabledDash, disabledValid, beforeE, afterE, nE0 }),
  )

  // ---------- BZ.f 清空后失焦：保持空 / 按钮 disabled / 时间不变；Esc 才回填 ----------
  await ev(cdp, '__lrc.clearSel()')
  await ev(cdp, `__lrc.clickLineCheckbox(${J(l0)})`)
  await sleep(40)
  const nF0 = await ev(cdp, '__lrc.logLen()')
  const beforeF = await ev(cdp, `__lrc.times(${J(l0)})`)
  await setShiftDraft(cdp, '-500')
  await clickShiftApply(cdp)
  const movedF = await ev(cdp, `({ t0: __lrc.times(${J(l0)}), logLen: __lrc.logLen() })`)

  // 真实聚焦输入框 → 清空 → 点面板标题，制造真实失焦
  const inputPoint = await ev(
    cdp,
    `(function(){var r=${SHIFT_INPUT}.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`,
  )
  const clickAt = async (point) => {
    await mouse(cdp, 'mousePressed', Math.round(point.x), Math.round(point.y), { buttons: 1 })
    await sleep(15)
    await mouse(cdp, 'mouseReleased', Math.round(point.x), Math.round(point.y), { buttons: 0 })
    await sleep(40)
  }
  await clickAt(inputPoint)
  await setShiftDraft(cdp, '')
  const titlePoint = await ev(
    cdp,
    `(function(){var r=${SHIFT_INPUT}.closest('header').querySelector('h2').getBoundingClientRect();return {x:r.left+2,y:r.top+r.height/2}})()`,
  )
  await clickAt(titlePoint)
  const blurredF = await ev(
    cdp,
    `({
      draft: ${SHIFT_INPUT}.value,
      disabled: ${SHIFT_APPLY}.disabled,
      focused: document.activeElement === ${SHIFT_INPUT},
      t0: __lrc.times(${J(l0)}),
      logLen: __lrc.logLen(),
    })`,
  )

  // 重新聚焦后按 Esc 才回填上一次有效值
  await clickAt(inputPoint)
  await keyPress(cdp, 'Escape', 'Escape', 27)
  const escapedF = await ev(
    cdp,
    `({ draft: ${SHIFT_INPUT}.value, focused: document.activeElement === ${SHIFT_INPUT}, t0: __lrc.times(${J(l0)}) })`,
  )
  assert(
    checks,
    'BZ.f 清空失焦 → 保持空 / 按钮 disabled / 时间不变；Esc 才回填 -500',
    movedF.t0[0] === beforeF[0] - 500 && movedF.logLen === nF0 + 1 &&
      blurredF.draft === '' && blurredF.disabled === true && blurredF.focused === false &&
      eq(blurredF.t0, movedF.t0) && blurredF.logLen === movedF.logLen &&
      escapedF.draft === '-500' && escapedF.focused === false && eq(escapedF.t0, movedF.t0),
    J({ beforeF, movedF, blurredF, escapedF, nF0 }),
  )

  // ---------- BZ.g 输入 -99999 → 首行夹到 0（正常落盘），再输一次提示已在 0 点 ----------
  await ev(cdp, '__lrc.clearSel()')
  await ev(cdp, `__lrc.clickLineCheckbox(${J(l0)})`)
  await sleep(40)
  const nG0 = await ev(cdp, '__lrc.logLen()')
  const beforeG = await ev(cdp, `__lrc.times(${J(l0)})`)
  await setShiftDraft(cdp, '-99999')
  await clickShiftApply(cdp)
  const movedG = await ev(cdp, `({ t0: __lrc.times(${J(l0)}), logLen: __lrc.logLen() })`)
  await setShiftDraft(cdp, '-99999')
  await clickShiftApply(cdp)
  const clampedG = await ev(
    cdp,
    `({ t0: __lrc.times(${J(l0)}), logLen: __lrc.logLen(), toast: __lrc.toastText() })`,
  )
  assert(
    checks,
    'BZ.g 输入 -99999 → 首行夹到 0（正常落盘），再输一次提示已在 0 点',
    beforeG[0] > 0 && movedG.t0[0] === 0 && movedG.logLen === nG0 + 1 &&
      clampedG.t0[0] === 0 && clampedG.logLen === movedG.logLen &&
      clampedG.toast === '所选行已在 0 点，无法再向前移动',
    J({ beforeG, movedG, clampedG, nG0 }),
  )

  // ---------- BZ.h 输入 -99999（已是 0 的行）→ 原样不动 + 提示 ----------
  const nH0 = await ev(cdp, '__lrc.logLen()')
  const beforeH = await ev(cdp, `__lrc.times(${J(l0)})`)
  await setShiftDraft(cdp, '-99999')
  await clickShiftApply(cdp)
  const afterH = await ev(
    cdp,
    `({ t0: __lrc.times(${J(l0)}), logLen: __lrc.logLen(), toast: __lrc.toastText() })`,
  )
  assert(
    checks,
    'BZ.h 输入 -99999（已是 0 的行）→ 原样不动 + 提示',
    eq(afterH.t0, beforeH) && afterH.logLen === nH0 &&
      afterH.toast === '所选行已在 0 点，无法再向前移动',
    J({ beforeH, afterH, nH0 }),
  )
}
