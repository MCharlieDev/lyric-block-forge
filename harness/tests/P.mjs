// harness/tests/P.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, keyPress, readState } from '../lib/app.mjs'

// P. 微调入口判定：混合拒绝；纯已打轴整组；单选未打轴/无选中静默
export default async function testP(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  const u = await ev(cdp, `__lrc.addBlank('未打轴P')`)
  await sleep(80)

  // P1: 混合集合 [l0,u] → 静默拒绝
  await clickBlock(cdp, l0)
  await clickBlock(cdp, u, MOD.ctrl)
  await ev(cdp, '__lrc.blur()')
  const p0 = await readState(cdp, ids)
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const p1 = await readState(cdp, ids)
  const selP1 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'P.混合集合微调 → 零日志', p1.n === p0.n, `${p0.n} -> ${p1.n}`)
  assert(checks, 'P.混合集合微调 → 零位移', eq(p1.times.l0, p0.times.l0), `${J(p0.times.l0)} -> ${J(p1.times.l0)}`)
  assert(checks, 'P.混合集合微调 → 选区不变', eq(selP1.lineIds, [l0, u]), J(selP1))

  // P2: 纯已打轴 ≥2 → 一条 selection-offset +10ms
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  await ev(cdp, '__lrc.blur()')
  const q0 = await readState(cdp, ids)
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const q1 = await readState(cdp, ids)
  const last2 = await ev(cdp, '__lrc.last()')
  assert(checks, 'P.已打轴多选微调 → selection-offset +10ms', last2.kind === 'selection-offset' && last2.delta.offsetMs === 10 && q1.n === q0.n + 1, `${last2.kind} ${last2.delta.offsetMs} ${q0.n} -> ${q1.n}`)

  // P3: 单选未打轴 → 静默（不落脏日志）
  await clickBlock(cdp, u)
  await ev(cdp, '__lrc.blur()')
  const r0 = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const r1 = await ev(cdp, '__lrc.logLen()')
  const ut = await ev(cdp, `__lrc.times(${J(u)})`)
  assert(checks, 'P.单选未打轴微调 → 零日志', r1 === r0, `${r0} -> ${r1}`)
  assert(checks, 'P.未打轴仍无时间戳', ut.length === 0, J(ut))

  // P4: 无选中 → 静默
  await ev(cdp, '__lrc.clearSel()')
  await ev(cdp, '__lrc.blur()')
  const s0 = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const s1 = await ev(cdp, '__lrc.logLen()')
  assert(checks, 'P.无选中微调 → 零日志', s1 === s0, `${s0} -> ${s1}`)
}
