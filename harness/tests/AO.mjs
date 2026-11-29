// harness/tests/AO.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { armPlayback, setupAudio } from '../lib/audio.mjs'
import { setView, stripPoint, viewStart, wheelAt } from '../lib/gestures.mjs'

// AO：动画进行中的用户手势 → 立即停在当前位置
export default async function testAO(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: true, followResumeMode: 'snap' })`)
  await setupAudio(cdp)
  await setView(cdp, 12000, 5000)
  const ok = await armPlayback(cdp, 13000)
  assert(checks, 'AO.开始播放', ok, '')
  await sleep(60)
  await ev(cdp, '__lrc.setClockMs(16200)')
  await sleep(70) // 动画进行中
  const p = await stripPoint(cdp)
  await wheelAt(cdp, p.x, p.y, 0, 40)
  await sleep(250) // ≥2.5× 滚轮收敛（~100ms）：取样前先落定
  const vA = await viewStart(cdp)
  await sleep(150)
  const vB = await viewStart(cdp)
  assert(checks, 'AO.手势后视口落定且不再推进 |vB-vA|<=0.5', Math.abs(vB - vA) <= 0.5, `${vA} -> ${vB}`)
  assert(checks, 'AO.滚轮真暂停 isPlaying=false', (await ev(cdp, '__lrc.isPlaying()')) === false, '')
  assert(checks, 'AO.停在中间位置（非终点15200）', Math.abs(vB - 15200) > 5, String(vB))
}
