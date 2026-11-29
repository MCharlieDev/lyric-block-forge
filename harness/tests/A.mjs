// harness/tests/A.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev } from '../lib/cdp.mjs'
import { assert, clickBlock, dragBlock, readState } from '../lib/app.mjs'

export default async function testA(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  // 本用例验「拖动即落盘」的旧路径：关掉重大改变确认，避免卡在弹窗（确认框有独立用例 Y/Z/AA）
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: false })')
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'A.setup 选中 [l0,l1]，锚点=l1', eq(setup.lineIds, [l0, l1]) && setup.anchorLineId === l1, J(setup))
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  const after = await readState(cdp, ids)
  const last = await ev(cdp, '__lrc.last()')
  const off = last.delta.offsetMs
  assert(checks, 'A.新增恰好一条日志', after.n === before.n + 1, `${before.n} -> ${after.n}`)
  assert(checks, 'A.kind=selection-offset', last.kind === 'selection-offset', last.kind)
  assert(checks, 'A.scope=参与集{l0,l1}', eq(last.scope.lineIds.slice().sort(), [l0, l1].sort()), J(last.scope.lineIds))
  const d0 = after.times.l0[0] - before.times.l0[0]
  const d1 = after.times.l1[0] - before.times.l1[0]
  assert(checks, 'A.整组等量位移', d0 === off && d1 === off, `Δl0=${d0} Δl1=${d1} offsetMs=${off}`)
  assert(checks, 'A.位移量 ≥ 10ms', Math.abs(off) >= 10, String(off))
  assert(checks, 'A.非参与行不动', eq(after.times.l2, before.times.l2) && eq(after.times.l3, before.times.l3), `${J(after.times.l2)} ${J(after.times.l3)}`)
  assert(checks, 'A.[附加] 拖动后选区保持', eq(after.sel.lineIds, before.sel.lineIds), J(after.sel))
}
