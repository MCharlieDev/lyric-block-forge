// harness/tests/O.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, dragBlock, mouse, readState } from '../lib/app.mjs'

// O. 拖动入口集合级判定：混合→not-allowed；纯已打轴→整组
export default async function testO(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  const u = await ev(cdp, `__lrc.addBlank('未打轴O')`)
  await sleep(80)
  // O2 验「纯已打轴多选 → 拖动即落盘」的旧路径：关确认框（确认框流程另见 Y/Z/AA）
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: false })')

  // O1: 混合集合 [l0,u] → blocked
  await clickBlock(cdp, l0)
  await clickBlock(cdp, u, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'O.setup 混合集合 [l0,u]', eq(setup.lineIds, [l0, u]), J(setup))

  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const p = await ev(cdp, `__lrc.point(${J(l0)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  const n0 = await ev(cdp, '__lrc.logLen()')
  const t0 = await ev(cdp, `__lrc.times(${J(l0)})`)

  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  const stDown = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'O.混合集合按下 → not-allowed', stDown.cursor === 'not-allowed', J(stDown))
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(30)
  const stMove = await ev(cdp, `__lrc.style(${J(l0)})`)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const selMove = await ev(cdp, '__lrc.sel()')
  assert(checks, 'O.混合集合越阈值 → 不位移', stMove.transform === '', J(stMove))
  assert(checks, 'O.混合集合拖动中零日志', n1 === n0, `${n0} -> ${n1}`)
  assert(checks, 'O.混合集合拖动中选区不变', eq(selMove.lineIds, [l0, u]), J(selMove))
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
  const n2 = await ev(cdp, '__lrc.logLen()')
  const t1 = await ev(cdp, `__lrc.times(${J(l0)})`)
  const selAfter = await ev(cdp, '__lrc.sel()')
  assert(checks, 'O.混合集合松手 → 零日志、零位移、选区不变', n2 === n0 && eq(t1, t0) && eq(selAfter.lineIds, [l0, u]), `${n0} -> ${n2} ${J(t1)} ${J(selAfter)}`)

  // O2: 纯已打轴多选 [l0,l1,l2] → multi（整组）
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  await clickBlock(cdp, l2, MOD.ctrl)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  const after = await readState(cdp, ids)
  const last = await ev(cdp, '__lrc.last()')
  assert(checks, 'O.已打轴多选拖动 → 一条 selection-offset', last.kind === 'selection-offset' && after.n === before.n + 1, `${last.kind} ${before.n} -> ${after.n}`)
  assert(checks, 'O.scope=[l0,l1,l2]', eq(last.scope.lineIds.slice().sort(), [l0, l1, l2].sort()), J(last.scope.lineIds))
  const d0 = after.times.l0[0] - before.times.l0[0]
  const d1 = after.times.l1[0] - before.times.l1[0]
  const d2 = after.times.l2[0] - before.times.l2[0]
  assert(checks, 'O.整组等量位移 = offsetMs', d0 === last.delta.offsetMs && d1 === last.delta.offsetMs && d2 === last.delta.offsetMs, `${d0} ${d1} ${d2} off=${last.delta.offsetMs}`)
  assert(checks, 'O.非参与 l3 不动', eq(after.times.l3, before.times.l3), J(after.times.l3))
}
