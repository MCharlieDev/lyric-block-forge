// harness/tests/G.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, mouse } from '../lib/app.mjs'

export default async function testG(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2] = ids
  const sel0 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'G.setup 初始无选中', sel0.lineIds.length === 0, J(sel0))
  const n0 = await ev(cdp, '__lrc.logLen()')
  const p = await ev(cdp, `__lrc.point(${J(l2)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + 2, y0, { buttons: 1, button: 'left' })
  await sleep(20)
  await mouse(cdp, 'mouseReleased', x0 + 2, y0, { buttons: 0 })
  await sleep(50)
  const sel = await ev(cdp, '__lrc.sel()')
  const n1 = await ev(cdp, '__lrc.logLen()')
  const st = await ev(cdp, `__lrc.style(${J(l2)})`)
  assert(checks, 'G.阈值内 → 普通单选 l2', eq(sel.lineIds, [l2]) && sel.activeLineId === l2, J(sel))
  assert(checks, 'G.零日志（零.3）', n1 === n0, `${n0} -> ${n1}`)
  assert(checks, 'G.未留下命令式样式', st.transform === '' && st.zIndex === '', J(st))
  assert(checks, 'G.l0/l1 未被选中', !sel.lineIds.includes(l0) && !sel.lineIds.includes(l1), J(sel.lineIds))
}
