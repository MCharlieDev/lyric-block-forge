// harness/tests/PRE.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { armPlayback, setupAudio } from '../lib/audio.mjs'

export default async function testPRE(cdp, checks) {
  assert(checks, 'PRE.kernelReady', await ev(cdp, '__lrc.kernelReady()'), '')
  assert(checks, 'PRE.clockPatched', await ev(cdp, '__lrc.clockPatched()'), J(await ev(cdp, '__lrc.clockPatchError()')))
  const dur = await setupAudio(cdp)
  assert(checks, 'PRE.audioDurationMs > 0', typeof dur === 'number' && dur > 0, String(dur))
  const spec = await ev(cdp, '__lrc.audioSpec()')
  assert(checks, 'PRE.spec', !!spec && spec.durationMs > 0, J(spec))
  assert(checks, 'PRE.peakState ready', (await ev(cdp, '__lrc.peakState()')) === 'ready', J(await ev(cdp, '__lrc.peakState()')))
  const pk = await ev(cdp, '__lrc.peaks(0, 10000, 200)')
  assert(checks, 'PRE.peaks ok', typeof pk === 'string' && pk.indexOf('ok:') === 0, String(pk))
  // 播放驱动
  const ok = await armPlayback(cdp, 13000)
  assert(checks, 'PRE.playing', ok, '')
  const t = await ev(cdp, '__lrc.audioTimeMs()')
  assert(checks, 'PRE.audioTimeMs ≈ 13000', Math.abs(t - 13000) < 200, String(t))
}
