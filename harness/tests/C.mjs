// harness/tests/C.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, mouse } from '../lib/app.mjs'

export default async function testC(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const p = await ev(cdp, `__lrc.point(${J(l0)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(30)
  const s0 = await ev(cdp, `__lrc.style(${J(l0)})`)
  const s1 = await ev(cdp, `__lrc.style(${J(l1)})`)
  const okTransform = (s) => typeof s.transform === 'string' && s.transform.indexOf('translate3d') === 0
  assert(checks, 'C.l0 命令式 transform 生效', okTransform(s0), J(s0))
  assert(checks, 'C.l1 命令式 transform 生效', okTransform(s1), J(s1))
  assert(checks, 'C.l0 层级抬升 zIndex=10', s0.zIndex === '10', J(s0))
  assert(checks, 'C.l0 光标 grabbing', s0.cursor === 'grabbing', J(s0))
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
}
