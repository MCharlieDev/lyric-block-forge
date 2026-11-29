// harness/tests/AX.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, MOD, ev, sleep } from '../lib/cdp.mjs'
import { assert, keyPress } from '../lib/app.mjs'
import { armPlayback, setupAudio } from '../lib/audio.mjs'
import { pressAt, releaseAt, stripPoint, wheelAt } from '../lib/gestures.mjs'

// AX：移动播放头 → 暂停音频（范围=尺子擦洗 + 箭头拖动；缩放 / 打轴不触发）
export default async function testAX(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnSeek: true })`)
  await setupAudio(cdp)
  let ok = await armPlayback(cdp, 13000)
  assert(checks, 'AX.a 开始播放', ok, '')
  let rr = await ev(cdp, '__lrc.rulerRect()')
  await pressAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(60)
  assert(checks, 'AX.a 尺子按下即暂停', (await ev(cdp, '__lrc.isPlaying()')) === false, '')
  await releaseAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(60)
  assert(checks, 'AX.a 松手后仍暂停', (await ev(cdp, '__lrc.isPlaying()')) === false, '')

  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnSeek: false })`)
  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AX.b 开始播放', ok, '')
  rr = await ev(cdp, '__lrc.rulerRect()')
  await pressAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(50)
  await releaseAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(60)
  assert(checks, 'AX.b 尺子不暂停（设置关）', (await ev(cdp, '__lrc.isPlaying()')) === true, '')

  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnSeek: true })`)
  const ids = await ev(cdp, '__lrc.ids()')
  await ev(cdp, `__lrc.store.getState().selectLine(${J(ids[0])})`)
  await ev(cdp, '__lrc.blur()')
  const n0 = await ev(cdp, '__lrc.logLen()')
  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AX.c 开始播放', ok, '')
  await keyPress(cdp, 'Space', ' ', 32)
  await sleep(80)
  assert(checks, 'AX.c 打轴不暂停', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
  assert(checks, 'AX.c 打轴落一条日志', (await ev(cdp, '__lrc.logLen()')) === n0 + 1, `${n0} -> ${await ev(cdp, '__lrc.logLen()')}`)

  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AX.d 开始播放', ok, '')
  const p = await stripPoint(cdp)
  await wheelAt(cdp, p.x, p.y, 0, -100, MOD.ctrl)
  await sleep(60)
  assert(checks, 'AX.d 缩放不暂停', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
}
