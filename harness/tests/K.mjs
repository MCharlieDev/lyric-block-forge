// harness/tests/K.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, mouse } from '../lib/app.mjs'
import { setupAudio } from '../lib/audio.mjs'
import { setView } from '../lib/gestures.mjs'

export default async function testK(cdp, checks) {
  // 新语义下未打轴块排到已打轴块之后 → 先撑开时长并把视口移到未打轴块区段（同 J）
  await setupAudio(cdp)
  const u1 = await ev(cdp, `__lrc.addBlank('未打轴K1')`)
  await sleep(40)
  const u2 = await ev(cdp, `__lrc.addBlank('未打轴K2')`)
  await sleep(80)
  await setView(cdp, 24000, 12000)
  await sleep(120)
  await clickBlock(cdp, u1)
  await clickBlock(cdp, u2, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'K.setup 未打轴多选 [u1,u2]', eq(setup.lineIds, [u1, u2]), J(setup))

  const n0 = await ev(cdp, '__lrc.logLen()')
  const p = await ev(cdp, `__lrc.point(${J(u1)})`)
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
  assert(checks, 'K.blocked 未越阈值 → 当普通点击（选区归为被按行）', eq(sel.lineIds, [u1]) && sel.activeLineId === u1, J(sel))
  assert(checks, 'K.零日志', n1 === n0, `${n0} -> ${n1}`)
}
