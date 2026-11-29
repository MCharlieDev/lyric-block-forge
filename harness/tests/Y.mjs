// harness/tests/Y.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, dragBlock, readState } from '../lib/app.mjs'

// Y. 确认框：多选拖动先弹框、零落盘；点确认才落一条 selection-offset，行时间戳=落点
export default async function testY(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: true })')
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'Y.setup 选中 [l0,l1]', eq(setup.lineIds, [l0, l1]), J(setup))

  const l0text = await ev(cdp, `__lrc.state().document.lines.find(function(l){return l.id===${J(l0)}}).text`)
  const l1text = await ev(cdp, `__lrc.state().document.lines.find(function(l){return l.id===${J(l1)}}).text`)

  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)

  // 松手后：弹窗出现、零落盘、块保留临时位移停在落点
  const dlgOpen = await ev(cdp, '__lrc.majorDialogOpen()')
  const dlgText = await ev(cdp, '__lrc.majorDialogText()')
  const lineCount = await ev(cdp, '__lrc.majorDialogLineCount()')
  const deltaText = await ev(cdp, '__lrc.majorDialogDelta()')
  const nAfterDrag = await ev(cdp, '__lrc.logLen()')
  const stHeld = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'Y.松手 → 确认框出现', dlgOpen === true, J(dlgOpen))
  assert(checks, 'Y.松手未落盘（日志长度不变）', nAfterDrag === before.n, `${before.n} -> ${nAfterDrag}`)
  assert(checks, 'Y.弹窗列出受影响 2 行', lineCount === 2, String(lineCount))
  assert(checks, 'Y.弹窗含两行文本（行号+文本）', typeof dlgText === 'string' && dlgText.indexOf(l0text) >= 0 && dlgText.indexOf(l1text) >= 0, J(dlgText))
  assert(checks, 'Y.弹窗含变化量（+整数 ms）', typeof deltaText === 'string' && /^\+\d+ ms$/.test(deltaText), J(deltaText))
  assert(checks, 'Y.弹窗含可撤销性说明', typeof dlgText === 'string' && dlgText.indexOf('selection-offset') >= 0, J(dlgText))
  assert(checks, 'Y.块保留临时 transform（停在落点）', typeof stHeld.transform === 'string' && stHeld.transform.indexOf('translate3d') === 0, J(stHeld))
  assert(checks, 'Y.块层级抬升 zIndex=10', stHeld.zIndex === '10', J(stHeld))
  assert(checks, 'Y.块光标 grabbing', stHeld.cursor === 'grabbing', J(stHeld))

  // 点确认 → 落一条 selection-offset、行时间戳=落点
  const okBtn = await ev(cdp, '__lrc.clickMajorConfirm()')
  await sleep(80)
  const dlgClosed = await ev(cdp, '__lrc.majorDialogOpen()')
  const nAfterConfirm = await ev(cdp, '__lrc.logLen()')
  const last = await ev(cdp, '__lrc.last()')
  const after = await readState(cdp, ids)
  const stAfter = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'Y.点确认成功', okBtn === true, J(okBtn))
  assert(checks, 'Y.确认后弹窗关闭', dlgClosed === false, J(dlgClosed))
  assert(checks, 'Y.确认才落盘（日志 +1）', nAfterConfirm === before.n + 1, `${before.n} -> ${nAfterConfirm}`)
  assert(checks, 'Y.kind=selection-offset', last.kind === 'selection-offset', last.kind)
  assert(checks, 'Y.scope=[l0,l1]', eq(last.scope.lineIds.slice().sort(), [l0, l1].sort()), J(last.scope.lineIds))
  assert(checks, 'Y.弹窗变化量 = 实际 offsetMs', deltaText === `${last.delta.offsetMs > 0 ? '+' : ''}${last.delta.offsetMs} ms`, `${deltaText} vs ${last.delta.offsetMs}`)
  const d0 = after.times.l0[0] - before.times.l0[0]
  const d1 = after.times.l1[0] - before.times.l1[0]
  assert(checks, 'Y.两行位移 = offsetMs（落点）', d0 === last.delta.offsetMs && d1 === last.delta.offsetMs, `${d0} ${d1} off=${last.delta.offsetMs}`)
  assert(checks, 'Y.非参与行不动', eq(after.times.l2, before.times.l2) && eq(after.times.l3, before.times.l3), `${J(after.times.l2)} ${J(after.times.l3)}`)
  assert(checks, 'Y.确认后命令式样式清理', stAfter.transform === '' && stAfter.zIndex === '' && stAfter.cursor === '', J(stAfter))
}
