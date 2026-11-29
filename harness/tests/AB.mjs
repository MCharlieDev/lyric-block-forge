// harness/tests/AB.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, dragBlock, keyPress } from '../lib/app.mjs'

// AB. 拒绝提示 toast：blocked 拖动 / 混合微调各弹一条；~3.5s 自动消失；同文案去重
export default async function testAB(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  const u = await ev(cdp, `__lrc.addBlank('未打轴AB')`)
  await sleep(80)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)

  // 1) 混合集合拖动 → blocked → toast 含「未打轴」（不弹确认框）
  await clickBlock(cdp, l0)
  await clickBlock(cdp, u, MOD.ctrl)
  const n0 = await ev(cdp, '__lrc.logLen()')
  await dragBlock(cdp, l0, dx)
  const toastOn = await ev(cdp, '__lrc.toastOpen()')
  const toastMsg = await ev(cdp, '__lrc.toastText()')
  const dlg = await ev(cdp, '__lrc.majorDialogOpen()')
  assert(checks, 'AB.混合拖动 → 出现提示', toastOn === true, J(toastOn))
  assert(checks, 'AB.提示文本含「未打轴」', typeof toastMsg === 'string' && toastMsg.indexOf('未打轴') >= 0, J(toastMsg))
  assert(checks, 'AB.混合拖动 → 零日志', (await ev(cdp, '__lrc.logLen()')) === n0, `${n0}`)
  assert(checks, 'AB.混合拖动不弹确认框', dlg === false, J(dlg))

  // 2) ~3.5s 后自动消失
  await sleep(3700)
  const toastGone = await ev(cdp, '__lrc.toastOpen()')
  assert(checks, 'AB.~3.5s 后提示自动消失', toastGone === false, J(toastGone))

  // 3) 混合集合连按方向键微调 N 次 → 同文案仅一条（去重，不刷新计时）
  await clickBlock(cdp, l0)
  await clickBlock(cdp, u, MOD.ctrl)
  await ev(cdp, '__lrc.blur()')
  const seq0 = await ev(cdp, '__lrc.toastSeq()')
  for (let i = 0; i < 5; i += 1) await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  await sleep(50)
  const seq1 = await ev(cdp, '__lrc.toastSeq()')
  const toastMsg2 = await ev(cdp, '__lrc.toastText()')
  assert(checks, 'AB.连按 5 次微调 → 仅一条新提示（seq +1）', seq1 === seq0 + 1, `${seq0} -> ${seq1}`)
  assert(checks, 'AB.微调提示文本含「未打轴」', typeof toastMsg2 === 'string' && toastMsg2.indexOf('未打轴') >= 0, J(toastMsg2))
}
