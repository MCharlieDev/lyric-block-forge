// harness/tests/M.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev } from '../lib/cdp.mjs'
import { assert, clickBlock, keyPress, readState } from '../lib/app.mjs'

export default async function testM(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2] = ids
  // 多选
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const before = await readState(cdp, ids)
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const mid = await readState(cdp, ids)
  const lastMulti = await ev(cdp, '__lrc.last()')
  assert(checks, 'M.多选方向键 → 一条 selection-offset', lastMulti.kind === 'selection-offset' && mid.n === before.n + 1, `${lastMulti.kind} ${before.n} -> ${mid.n}`)
  assert(checks, 'M.多选步长 = +10ms', lastMulti.delta.offsetMs === 10, String(lastMulti.delta.offsetMs))
  assert(checks, 'M.整组 +10ms', mid.times.l0[0] - before.times.l0[0] === 10 && mid.times.l1[0] - before.times.l1[0] === 10, `${mid.times.l0[0] - before.times.l0[0]} ${mid.times.l1[0] - before.times.l1[0]}`)
  assert(checks, 'M.非选中 l2 不动', eq(mid.times.l2, before.times.l2), J(mid.times.l2))

  // 单选
  await clickBlock(cdp, l2)
  const before1 = await readState(cdp, ids)
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const after1 = await readState(cdp, ids)
  const lastSingle = await ev(cdp, '__lrc.last()')
  assert(checks, 'M.单选方向键 → 一条 manual-nudge', lastSingle.kind === 'manual-nudge' && after1.n === before1.n + 1, `${lastSingle.kind} ${before1.n} -> ${after1.n}`)
  assert(checks, 'M.单选步长 = +10ms', after1.times.l2[0] - before1.times.l2[0] === 10, `${before1.times.l2[0]} -> ${after1.times.l2[0]}`)
}
