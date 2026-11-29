// harness/tests/B.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, mouse, readState } from '../lib/app.mjs'

export default async function testB(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const p = await ev(cdp, `__lrc.point(${J(l0)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  const before = await readState(cdp, ids)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + Math.round(dx / 2), y0, { buttons: 1, button: 'left' })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(30)
  const mid = await readState(cdp, ids)
  assert(checks, 'B.拖动中日志零新增', mid.n === before.n, `${before.n} -> ${mid.n}`)
  assert(checks, 'B.拖动中行时间戳不变', eq(mid.times.l0, before.times.l0) && eq(mid.times.l1, before.times.l1), `${J(mid.times.l0)} ${J(mid.times.l1)}`)
  assert(checks, 'B.拖动中 document.version 不变', mid.version === before.version, `${before.version} -> ${mid.version}`)
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
}
