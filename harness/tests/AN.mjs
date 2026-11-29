// harness/tests/AN.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { advanceTo, armPlayback, setupAudio } from '../lib/audio.mjs'
import { distinctValues, setView, viewStart } from '../lib/gestures.mjs'

// AN：翻页到位后不重复触发（单调不减、不冲过目标）
export default async function testAN(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
  await setupAudio(cdp)
  await setView(cdp, 12000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  await ev(cdp, '__lrc.recordStart()')
  await advanceTo(cdp, 16200, 500)
  const samples = await ev(cdp, '__lrc.recStop()')
  const final = await viewStart(cdp)
  let mono = true
  for (let i = 1; i < samples.length; i++) if (samples[i].s < samples[i - 1].s - 0.5) mono = false
  const maxS = samples.reduce((m, s) => Math.max(m, s.s), -Infinity)
  const mid = distinctValues(samples, 12001, 15190)
  assert(checks, 'AN.final≈15200±3', Math.abs(final - 15200) <= 3, String(final))
  assert(checks, 'AN.单调不减', mono, '')
  assert(checks, 'AN.不冲过目标 max ≤ target+1', maxS <= 15201, String(maxS))
  assert(checks, 'AN.动画中间值≥4', mid.length >= 4, J(mid))
}
