// harness/tests/AS.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { armPlayback, setupAudio } from '../lib/audio.mjs'
import { distinctValues, pressAt, releaseAt, setView, viewStart } from '../lib/gestures.mjs'

// AS：B 模式上限跟随 → 点归位按钮 → 拉回（带动画）+ 恢复跟随
export default async function testAS(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'pause', pauseAudioOnPan: false })`)
  await setupAudio(cdp)
  await setView(cdp, 10000, 5000)
  await ev(cdp, '__lrc.setFollowPaused(true)')
  await armPlayback(cdp, 18000) // offset 8000 = 1.6W 屏外右侧
  await sleep(150)
  assert(checks, 'AS.屏外箭头出现', await ev(cdp, '__lrc.hintVisible()'), String(await ev(cdp, '__lrc.hintDisplay()')))
  assert(checks, 'AS.侧别 right', (await ev(cdp, '__lrc.hintSide()')) === 'right', String(await ev(cdp, '__lrc.hintSide()')))
  assert(checks, 'AS.归位按钮同时出现', (await ev(cdp, '__lrc.resetDisplay()')) !== 'none', String(await ev(cdp, '__lrc.resetDisplay()')))
  const rr = await ev(cdp, '__lrc.resetRect()')
  assert(checks, 'AS.归位按钮 rect 可命中', !!rr && rr.width > 0, J(rr))
  await ev(cdp, '__lrc.recordStart()')
  await pressAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(30)
  await releaseAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(400)
  const samples = await ev(cdp, '__lrc.recStop()')
  const final = await viewStart(cdp)
  const mid = distinctValues(samples, 10001, 16990)
  assert(checks, 'AS.归位动画中间值≥3', mid.length >= 3, J(mid))
  assert(checks, 'AS.归位到 17000±3', Math.abs(final - 17000) <= 3, String(final))
  await ev(cdp, '__lrc.setClockMs(24000)')
  await sleep(320)
  const final2 = await viewStart(cdp)
  assert(checks, 'AS.归位后恢复跟随 ≈23000', Math.abs(final2 - 23000) <= 3, String(final2))
}
