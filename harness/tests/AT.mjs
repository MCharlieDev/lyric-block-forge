// harness/tests/AT.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { setupAudio } from '../lib/audio.mjs'
import { setView } from '../lib/gestures.mjs'

// AT：屏外箭头出现 / 消失 / 侧别（含归位同步）
export default async function testAT(cdp, checks) {
  await setupAudio(cdp)
  await setView(cdp, 10000, 5000)
  await ev(cdp, '__lrc.seekAudio(4000)')
  await sleep(120)
  assert(checks, 'AT.左侧箭头显示', await ev(cdp, '__lrc.hintVisible()'), String(await ev(cdp, '__lrc.hintDisplay()')))
  assert(checks, 'AT.侧别 left', (await ev(cdp, '__lrc.hintSide()')) === 'left', String(await ev(cdp, '__lrc.hintSide()')))
  assert(checks, 'AT.箭头文字 ◀', (await ev(cdp, '__lrc.hintText()')) === '◀', String(await ev(cdp, '__lrc.hintText()')))
  assert(checks, 'AT.归位按钮显示', (await ev(cdp, '__lrc.resetDisplay()')) !== 'none', String(await ev(cdp, '__lrc.resetDisplay()')))
  await ev(cdp, '__lrc.seekAudio(18000)')
  await sleep(120)
  assert(checks, 'AT.右侧箭头显示', await ev(cdp, '__lrc.hintVisible()'), String(await ev(cdp, '__lrc.hintDisplay()')))
  assert(checks, 'AT.侧别 right', (await ev(cdp, '__lrc.hintSide()')) === 'right', String(await ev(cdp, '__lrc.hintSide()')))
  assert(checks, 'AT.箭头文字 ▶', (await ev(cdp, '__lrc.hintText()')) === '▶', String(await ev(cdp, '__lrc.hintText()')))
  await ev(cdp, '__lrc.seekAudio(13000)')
  await sleep(120)
  assert(checks, 'AT.视窗内箭头隐藏', (await ev(cdp, '__lrc.hintDisplay()')) === 'none', String(await ev(cdp, '__lrc.hintDisplay()')))
  assert(checks, 'AT.视窗内归位隐藏', (await ev(cdp, '__lrc.resetDisplay()')) === 'none', String(await ev(cdp, '__lrc.resetDisplay()')))
}
