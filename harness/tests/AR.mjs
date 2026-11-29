// harness/tests/AR.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { armPlayback, setupAudio } from '../lib/audio.mjs'
import { moveTo, pressAt, releaseAt, setView, viewStart } from '../lib/gestures.mjs'

// AR：B 模式 + 滚动条拖拽 → followPaused；再按播放不瞬移（A 模式对照会拉回）
export default async function testAR(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: false, followResumeMode: 'pause' })`)
  await setupAudio(cdp)
  await ev(cdp, '__lrc.setFollowPaused(false)')
  await setView(cdp, 12000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  const th = await ev(cdp, '__lrc.scrollbarThumbRect()')
  assert(checks, 'AR.拇指可见', !!th && th.width > 0, J(th))
  await pressAt(cdp, Math.round(th.x), Math.round(th.y))
  await sleep(30)
  await moveTo(cdp, Math.round(th.x + 10), Math.round(th.y))
  await sleep(30)
  await releaseAt(cdp, Math.round(th.x + 10), Math.round(th.y))
  await sleep(80)
  const V0 = await viewStart(cdp)
  assert(checks, 'AR.B 拖拽确实平移了视口 V0>12000', V0 > 12000 + 100, String(V0))
  assert(checks, 'AR.B 拖拽未暂停（pauseAudioOnPan 关）', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
  await ev(cdp, '__lrc.pauseAudio()')
  await sleep(30)
  await ev(cdp, '__lrc.playAudio()')
  await sleep(120)
  const V1 = await viewStart(cdp)
  assert(checks, 'AR.B 再按播放不瞬移 |V1-V0|<=2', Math.abs(V1 - V0) <= 2, `${V0} -> ${V1}`)
  await ev(cdp, '__lrc.setClockMs(30000)')
  await sleep(200)
  const V2 = await viewStart(cdp)
  assert(checks, 'AR.B 播放头跑远仍不跟随 |V2-V0|<=2', Math.abs(V2 - V0) <= 2, `${V0} -> ${V2}`)

  // A 模式对照：snap → 出屏后自动拉回
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
  await ev(cdp, '__lrc.setFollowPaused(false)')
  await ev(cdp, '__lrc.setClockMs(13000)')
  await setView(cdp, 12000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  const th2 = await ev(cdp, '__lrc.scrollbarThumbRect()')
  await pressAt(cdp, Math.round(th2.x), Math.round(th2.y))
  await sleep(30)
  await moveTo(cdp, Math.round(th2.x + 10), Math.round(th2.y))
  await sleep(30)
  await releaseAt(cdp, Math.round(th2.x + 10), Math.round(th2.y))
  await sleep(80)
  await ev(cdp, '__lrc.setClockMs(30000)')
  await sleep(320)
  const V3 = await viewStart(cdp)
  assert(checks, 'AR.A 对照：出屏后拉回 ≈29000', Math.abs(V3 - 29000) <= 3, String(V3))
}
