// harness/tests/AU.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { setupAudio } from '../lib/audio.mjs'
import { moveTo, pressAt, releaseAt, setView, viewGeom } from '../lib/gestures.mjs'

// AU：箭头拖动（只往视窗内、反向拖不动；拖动中保持挂载）
export default async function testAU(cdp, checks) {
  await setupAudio(cdp)
  await setView(cdp, 10000, 5000)
  await ev(cdp, '__lrc.setFollowPaused(true)')
  await ev(cdp, '__lrc.seekAudio(20000)')
  await sleep(150)
  const hr = await ev(cdp, '__lrc.hintRect()')
  const host = await ev(cdp, '__lrc.hintHostRect()')
  const geom = await viewGeom(cdp)
  const W = geom.viewportWidthPx
  const ppms = geom.pixelsPerMs
  assert(checks, 'AU.右侧箭头存在', (await ev(cdp, '__lrc.hintSide()')) === 'right', String(await ev(cdp, '__lrc.hintSide()')))
  await pressAt(cdp, Math.round(hr.x), Math.round(hr.y))
  await sleep(40)
  const t1 = await ev(cdp, '__lrc.audioTimeMs()')
  const exp1 = 10000 + (W - 14) / ppms
  assert(checks, 'AU.按下→播放头瞬移到箭头处', Math.abs(t1 - exp1) < 80, `${t1} vs ${exp1}`)
  assert(checks, 'AU.拖动中不透明度 0 且仍挂载', (await ev(cdp, '__lrc.hintOpacity()')) === '0' && (await ev(cdp, '__lrc.hintMounted()')), `op=${await ev(cdp, '__lrc.hintOpacity()')}`)
  await moveTo(cdp, Math.round(host.left + W * 0.5), Math.round(hr.y))
  await sleep(40)
  const t2 = await ev(cdp, '__lrc.audioTimeMs()')
  const exp2 = 10000 + (W * 0.5) / ppms
  assert(checks, 'AU.拖到中部 ≈ 视窗中点时间', Math.abs(t2 - exp2) < 80, `${t2} vs ${exp2}`)
  await moveTo(cdp, Math.round(host.left + W + 300), Math.round(hr.y))
  await sleep(40)
  const t3 = await ev(cdp, '__lrc.audioTimeMs()')
  const exp3 = 10000 + W / ppms
  assert(checks, 'AU.反向拖出右侧被 clamp 到右边界', Math.abs(t3 - exp3) < 80, `${t3} vs ${exp3}`)
  await moveTo(cdp, Math.round(host.left + W * 0.3), Math.round(hr.y))
  await sleep(40)
  const t4 = await ev(cdp, '__lrc.audioTimeMs()')
  const exp4 = 10000 + (W * 0.3) / ppms
  assert(checks, 'AU.拖到 30% 位置', Math.abs(t4 - exp4) < 80, `${t4} vs ${exp4}`)
  await releaseAt(cdp, Math.round(host.left + W * 0.3), Math.round(hr.y))
  await sleep(150)
  assert(checks, 'AU.松手后箭头隐藏', (await ev(cdp, '__lrc.hintDisplay()')) === 'none', String(await ev(cdp, '__lrc.hintDisplay()')))
  assert(checks, 'AU.松手后不透明度复位 1', (await ev(cdp, '__lrc.hintOpacity()')) === '1', String(await ev(cdp, '__lrc.hintOpacity()')))
  assert(checks, 'AU.松手后仍挂载', await ev(cdp, '__lrc.hintMounted()'), '')
}
