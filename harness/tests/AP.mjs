// harness/tests/AP.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { armPlayback, setupAudio } from '../lib/audio.mjs'
import { distinctValues, moveTo, pickBlockPoint, pressAt, releaseAt, setView, viewStart } from '../lib/gestures.mjs'

// AP：拖块挂起（snap 子案：松手立即拉回；pause 子案：松手不拉回） 
export default async function testAP(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ confirmMajorChange: false, followResumeMode: 'snap' })`)
  await setupAudio(cdp)
  await setView(cdp, 11000, 5000)
  await armPlayback(cdp, 13000) // offset 2000 = 0.4W 安全区
  await sleep(60)
  const blk = await pickBlockPoint(cdp)
  await ev(cdp, '__lrc.recordStart()')
  await pressAt(cdp, blk.x, blk.y)
  await sleep(30)
  await ev(cdp, '__lrc.setClockMs(15250)') // offset 0.85W（无挂起会触发）
  await sleep(120)
  const during = await viewStart(cdp)
  await moveTo(cdp, blk.x + 30, blk.y)
  await sleep(20)
  await moveTo(cdp, blk.x + 55, blk.y)
  await sleep(20)
  await releaseAt(cdp, blk.x + 55, blk.y)
  await sleep(400)
  const samples = await ev(cdp, '__lrc.recStop()')
  const final = await viewStart(cdp)
  const mid = distinctValues(samples, 11001, 14245)
  assert(checks, 'AP.snap 挂起期视口不动 |during-11000|<=2', Math.abs(during - 11000) <= 2, String(during))
  assert(checks, 'AP.snap 松手后动画中间值≥3', mid.length >= 3, J(mid))
  assert(checks, 'AP.snap final≈14250±3', Math.abs(final - 14250) <= 3, String(final))

  // pause 子案：松手不拉回，且此后持续不跟随
  await ev(cdp, '__lrc.setFollowPaused(false)')
  await ev(cdp, '__lrc.setClockMs(13000)')
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'pause' })`)
  await setView(cdp, 11000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  const blk2 = await pickBlockPoint(cdp)
  await pressAt(cdp, blk2.x, blk2.y)
  await sleep(30)
  await ev(cdp, '__lrc.setClockMs(15250)')
  await sleep(120)
  await moveTo(cdp, blk2.x + 30, blk2.y)
  await sleep(20)
  await moveTo(cdp, blk2.x + 55, blk2.y)
  await sleep(20)
  await releaseAt(cdp, blk2.x + 55, blk2.y)
  await sleep(300)
  const afterRelease = await viewStart(cdp)
  await ev(cdp, '__lrc.setClockMs(18000)')
  await sleep(200)
  const afterMore = await viewStart(cdp)
  assert(checks, 'AP.pause 松手后不拉回 |afterRelease-11000|<=2', Math.abs(afterRelease - 11000) <= 2, String(afterRelease))
  assert(checks, 'AP.pause 继续播放仍不跟随 |afterMore-11000|<=2', Math.abs(afterMore - 11000) <= 2, String(afterMore))
}
