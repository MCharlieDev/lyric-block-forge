// harness/tests/J.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, mouse } from '../lib/app.mjs'
import { setupAudio } from '../lib/audio.mjs'
import { setView } from '../lib/gestures.mjs'

export default async function testJ(cdp, checks) {
  // 新语义：未打轴块排在最后一块已打轴块之后，demo 4 行已打轴会把两个未打轴块推到时长尾部
  // （第二个恰好压在时长末端、点不到）。导入 60s 音频撑开时长，并把视口移到未打轴块区段，
  // 保持本用例「未打轴多选 + blocked」的意图不变。
  await setupAudio(cdp)
  const u1 = await ev(cdp, `__lrc.addBlank('未打轴J1')`)
  await sleep(40)
  const u2 = await ev(cdp, `__lrc.addBlank('未打轴J2')`)
  await sleep(80)
  await setView(cdp, 24000, 12000)
  await sleep(120)
  await clickBlock(cdp, u1)
  await clickBlock(cdp, u2, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'J.setup 未打轴多选 [u1,u2]', eq(setup.lineIds, [u1, u2]), J(setup))

  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const p = await ev(cdp, `__lrc.point(${J(u1)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)

  const n0 = await ev(cdp, '__lrc.logLen()')

  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  const stDown = await ev(cdp, `__lrc.style(${J(u1)})`)
  assert(checks, 'J.按下 → 光标 not-allowed', stDown.cursor === 'not-allowed', J(stDown))

  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(30)
  const stMove = await ev(cdp, `__lrc.style(${J(u1)})`)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const selMove = await ev(cdp, '__lrc.sel()')
  assert(checks, 'J.越阈值拖动 → 不位移（无 transform）', stMove.transform === '', J(stMove))
  assert(checks, 'J.拖动中零日志', n1 === n0, `${n0} -> ${n1}`)
  assert(checks, 'J.拖动中选区不变', eq(selMove.lineIds, [u1, u2]), J(selMove))

  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
  const selAfter = await ev(cdp, '__lrc.sel()')
  const n2 = await ev(cdp, '__lrc.logLen()')
  const stAfter = await ev(cdp, `__lrc.style(${J(u1)})`)
  assert(checks, 'J.松手 → 零日志、选区不变', n2 === n0 && eq(selAfter.lineIds, [u1, u2]), `${n0} -> ${n2} ${J(selAfter)}`)
  assert(checks, 'J.松手 → not-allowed 光标清理', stAfter.cursor === '', J(stAfter))
}
