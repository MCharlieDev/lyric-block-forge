// harness/tests/I.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'

export default async function testI(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2] = ids
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l2, MOD.shift)
  const sel = await ev(cdp, '__lrc.sel()')
  assert(checks, 'I.Shift 范围选 l0..l2 = [l0,l1,l2]', eq(sel.lineIds, [l0, l1, l2]), J(sel))
  assert(checks, 'I.activeLineId=l2（目标本身是同类型成员）', sel.activeLineId === l2, J(sel))
  assert(checks, 'I.锚点不变 = l0', sel.anchorLineId === l0, J(sel))
}
