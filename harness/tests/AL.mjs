// harness/tests/AL.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { advanceTo, armPlayback, setupAudio } from '../lib/audio.mjs'
import { distinctValues, setView, viewStart } from '../lib/gestures.mjs'

// AL：屏内越过触发点 → 平滑翻页（有中间值，非瞬移）
export default async function testAL(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
  await setupAudio(cdp)
  await setView(cdp, 12000, 5000)
  const ok = await armPlayback(cdp, 13000)
  assert(checks, 'AL.开始播放', ok, '')
  await sleep(60)
  const pre = await viewStart(cdp)
  await ev(cdp, '__lrc.recordStart()')
  await advanceTo(cdp, 16200, 320) // offset 4200 = 0.84W → 触发
  const samples = await ev(cdp, '__lrc.recStop()')
  const final = await viewStart(cdp)
  const mid = distinctValues(samples, 12001, 15190)
  assert(checks, 'AL.起跳前 viewStart≈12000', Math.abs(pre - 12000) <= 3, String(pre))
  assert(checks, 'AL.动画中间值≥3（平滑非瞬移）', mid.length >= 3, J(mid))
  assert(checks, 'AL.final≈15200±3', Math.abs(final - 15200) <= 3, String(final))
  assert(checks, 'AL.isPlaying 真', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
}
