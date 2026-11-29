// harness/tests/E.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, eq, ev } from '../lib/cdp.mjs'
import { assert, clickBlock, dragBlock, readState } from '../lib/app.mjs'

export default async function testE(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  await clickBlock(cdp, l0)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  const after = await readState(cdp, ids)
  const last = await ev(cdp, '__lrc.last()')
  assert(checks, 'E.单块已打轴拖动 → 一条 manual-nudge', last.kind === 'manual-nudge', last.kind)
  assert(checks, 'E.scope=[l0]', eq(last.scope.lineIds, [l0]), J(last.scope.lineIds))
  assert(checks, 'E.日志+1', after.n === before.n + 1, `${before.n} -> ${after.n}`)
  assert(checks, 'E.l0 位移 = offsetMs', after.times.l0[0] - before.times.l0[0] === last.delta.offsetMs, `Δ=${after.times.l0[0] - before.times.l0[0]} off=${last.delta.offsetMs}`)
  assert(checks, 'E.l1 未动', eq(after.times.l1, before.times.l1), J(after.times.l1))
}
