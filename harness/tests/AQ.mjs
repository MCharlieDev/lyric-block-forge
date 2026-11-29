// harness/tests/AQ.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { armPlayback, setupAudio } from '../lib/audio.mjs'
import { setView, stripPoint, viewGeom, viewStart, wheelAt } from '../lib/gestures.mjs'

// AQ：B 模式 + 滚轮平移 → followPaused；再按播放不瞬移（A 模式对照会拉回）
export default async function testAQ(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: false, followResumeMode: 'pause' })`)
  await setupAudio(cdp)
  await ev(cdp, '__lrc.setFollowPaused(false)')
  await setView(cdp, 12000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  const p = await stripPoint(cdp)
  await wheelAt(cdp, p.x, p.y, 0, 40)
  await sleep(250) // ≥2.5× 滚轮收敛（~100ms）：基线取落定后值
  const V0 = await viewStart(cdp)
  assert(checks, 'AQ.B 滚轮后仍在播放（pauseAudioOnPan 关）', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
  assert(checks, 'AQ.B 滚轮确实平移了视口 V0>12000', V0 > 12000 + 5, String(V0))
  const geom = await viewGeom(cdp)
  const wheelTarget = 12000 + (40 * 1.0) / geom.pixelsPerMs
  assert(checks, 'AQ.B 滚轮最终收敛到目标 ±3', Math.abs(V0 - wheelTarget) <= 3, `${V0} vs ${wheelTarget}`)
  await ev(cdp, '__lrc.pauseAudio()')
  await sleep(30)
  await ev(cdp, '__lrc.playAudio()')
  await sleep(120)
  const V1 = await viewStart(cdp)
  assert(checks, 'AQ.B 再按播放不瞬移 |V1-V0|<=2', Math.abs(V1 - V0) <= 2, `${V0} -> ${V1}`)
  await ev(cdp, '__lrc.setClockMs(18000)')
  await sleep(200)
  const V2 = await viewStart(cdp)
  assert(checks, 'AQ.B 播放头跑远仍不跟随 |V2-V0|<=2', Math.abs(V2 - V0) <= 2, `${V0} -> ${V2}`)

  // A 模式对照：snap → 出屏后自动拉回
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
  await ev(cdp, '__lrc.setFollowPaused(false)')
  await ev(cdp, '__lrc.setClockMs(13000)')
  await setView(cdp, 12000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  const p2 = await stripPoint(cdp)
  await wheelAt(cdp, p2.x, p2.y, 0, 40)
  await sleep(80)
  await ev(cdp, '__lrc.setClockMs(18000)')
  await sleep(320)
  const V3 = await viewStart(cdp)
  assert(checks, 'AQ.A 对照：出屏后拉回 ≈17000', Math.abs(V3 - 17000) <= 3, String(V3))
}
