// harness/tests/AM.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { advanceTo, armPlayback, setupAudio } from '../lib/audio.mjs'
import { distinctValues, setView, viewStart } from '../lib/gestures.mjs'

// AM：播放头已在屏外 → 直接跳（无中间值）
export default async function testAM(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
  await setupAudio(cdp)
  await setView(cdp, 12000, 5000)
  const ok = await armPlayback(cdp, 13000)
  assert(checks, 'AM.开始播放', ok, '')
  await sleep(60)
  await ev(cdp, '__lrc.recordStart()')
  await advanceTo(cdp, 18000, 320) // offset 6000 = 1.2W → 屏外
  const samples = await ev(cdp, '__lrc.recStop()')
  const final = await viewStart(cdp)
  const mid = distinctValues(samples, 12001, 16995)
  assert(checks, 'AM.屏外直跳无中间值', mid.length === 0, J(mid))
  assert(checks, 'AM.final≈17000±2', Math.abs(final - 17000) <= 2, String(final))
}
