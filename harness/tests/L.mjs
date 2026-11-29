// harness/tests/L.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, mouse, readState } from '../lib/app.mjs'

export default async function testL(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, , l3] = ids
  await clickBlock(cdp, l0)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const before = await readState(cdp, ids)

  const p = await ev(cdp, `__lrc.point(${J(l3)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  const selDown = await ev(cdp, '__lrc.sel()')
  assert(checks, 'L.按下未选中块 → 先归为单选 [l3]', eq(selDown.lineIds, [l3]), J(selDown))
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(30)
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)

  const after = await readState(cdp, ids)
  const last = await ev(cdp, '__lrc.last()')
  assert(checks, 'L.拖动只动 l3（scope=[l3]）', last.kind === 'manual-nudge' && eq(last.scope.lineIds, [l3]), `${last.kind} ${J(last.scope.lineIds)}`)
  assert(checks, 'L.l3 已移动', after.times.l3[0] !== before.times.l3[0], `${J(before.times.l3)} -> ${J(after.times.l3)}`)
  assert(checks, 'L.l0 未动（原选中被归位）', eq(after.times.l0, before.times.l0), `${J(before.times.l0)} -> ${J(after.times.l0)}`)
  assert(checks, 'L.l1 未动', eq(after.times.l1, before.times.l1), `${J(before.times.l1)} -> ${J(after.times.l1)}`)
}
