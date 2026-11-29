// harness/tests/AW.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, MOD, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { armPlayback, setupAudio } from '../lib/audio.mjs'
import { moveTo, pressAt, releaseAt, stripPoint, wheelAt } from '../lib/gestures.mjs'

// AW：平移视窗 → 暂停音频（范围=滚动条拖拽 + 滚轮；ctrl+滚轮缩放不触发）
export default async function testAW(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: true })`)
  await setupAudio(cdp)
  let ok = await armPlayback(cdp, 13000)
  assert(checks, 'AW.a 开始播放', ok, '')
  const th = await ev(cdp, '__lrc.scrollbarThumbRect()')
  assert(checks, 'AW.拇指可见', !!th && th.width > 0, J(th))
  await pressAt(cdp, Math.round(th.x), Math.round(th.y))
  await sleep(60)
  assert(checks, 'AW.a 拇指按下即暂停', (await ev(cdp, '__lrc.isPlaying()')) === false, '')
  await moveTo(cdp, Math.round(th.x + 40), Math.round(th.y))
  await sleep(30)
  await releaseAt(cdp, Math.round(th.x + 40), Math.round(th.y))
  await sleep(60)
  assert(checks, 'AW.a 松手后仍暂停', (await ev(cdp, '__lrc.isPlaying()')) === false, '')

  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: false })`)
  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AW.b 开始播放', ok, '')
  let p = await stripPoint(cdp)
  await wheelAt(cdp, p.x, p.y, 0, 40)
  await sleep(60)
  assert(checks, 'AW.b 滚轮不暂停（设置关）', (await ev(cdp, '__lrc.isPlaying()')) === true, '')

  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: true })`)
  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AW.c 开始播放', ok, '')
  p = await stripPoint(cdp)
  await wheelAt(cdp, p.x, p.y, 0, 40)
  await sleep(60)
  assert(checks, 'AW.c 滚轮即暂停', (await ev(cdp, '__lrc.isPlaying()')) === false, '')

  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AW.d 开始播放', ok, '')
  const before = await ev(cdp, '__lrc.viewInfo()')
  await wheelAt(cdp, p.x, p.y, 0, -100, MOD.ctrl)
  await sleep(60)
  const after = await ev(cdp, '__lrc.viewInfo()')
  assert(checks, 'AW.d 缩放改变 ppms', Math.abs(after.pixelsPerMs - before.pixelsPerMs) > 1e-9, `${before.pixelsPerMs} -> ${after.pixelsPerMs}`)
  assert(checks, 'AW.d 缩放不暂停', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
}
