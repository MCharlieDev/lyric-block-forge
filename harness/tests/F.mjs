// harness/tests/F.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, dragBlock } from '../lib/app.mjs'

export default async function testF(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const u = await ev(cdp, `__lrc.addBlank('未打轴F')`)
  await sleep(80)
  await clickBlock(cdp, u)
  const selBefore = await ev(cdp, '__lrc.sel()')
  assert(checks, 'F.setup 选中未打轴行', eq(selBefore.lineIds, [u]), J(selBefore))
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const n0 = await ev(cdp, '__lrc.logLen()')
  const before = await ev(cdp, `__lrc.times(${J(u)})`)
  await dragBlock(cdp, u, dx)
  const after = await ev(cdp, `__lrc.times(${J(u)})`)
  const last = await ev(cdp, '__lrc.last()')
  const n1 = await ev(cdp, '__lrc.logLen()')
  assert(checks, 'F.单块未打轴拖动 → 一条 manual-timestamp', last.kind === 'manual-timestamp', last.kind)
  assert(checks, 'F.scope=[u]', eq(last.scope.lineIds, [u]), J(last.scope.lineIds))
  assert(checks, 'F.日志+1', n1 === n0 + 1, `${n0} -> ${n1}`)
  assert(checks, 'F.未打轴 → 已打轴（1 个时间戳）', before.length === 0 && after.length === 1, `${J(before)} -> ${J(after)}`)
  assert(checks, 'F.落点 ≥ 10ms', after[0] >= 10, J(after))
}
