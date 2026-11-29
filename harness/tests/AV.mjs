// harness/tests/AV.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, reset } from '../lib/app.mjs'

// AV：三项设置的默认值 / 持久化 / 非法值白名单回退
export default async function testAV(cdp, checks) {
  await ev(cdp, `localStorage.removeItem('lrc-editor:lrc-editor/settings')`)
  await reset(cdp)
  const d = await ev(cdp, '__lrc.settings()')
  assert(checks, 'AV.默认 followResumeMode=snap', d.followResumeMode === 'snap', String(d.followResumeMode))
  assert(checks, 'AV.默认 pauseAudioOnPan=true', d.pauseAudioOnPan === true, String(d.pauseAudioOnPan))
  assert(checks, 'AV.默认 pauseAudioOnSeek=true', d.pauseAudioOnSeek === true, String(d.pauseAudioOnSeek))
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'pause', pauseAudioOnPan: false, pauseAudioOnSeek: false })`)
  await sleep(400)
  const raw = await ev(cdp, '__lrc.storedSettingsRaw()')
  assert(checks, 'AV.写盘 followResumeMode:pause', typeof raw === 'string' && raw.indexOf('"followResumeMode":"pause"') >= 0, String(raw).slice(0, 220))
  assert(checks, 'AV.写盘 pauseAudioOnPan:false', typeof raw === 'string' && raw.indexOf('"pauseAudioOnPan":false') >= 0, String(raw).slice(0, 220))
  assert(checks, 'AV.写盘 pauseAudioOnSeek:false', typeof raw === 'string' && raw.indexOf('"pauseAudioOnSeek":false') >= 0, String(raw).slice(0, 220))
  const bad = await ev(cdp, `__lrc.hydrateSettings({ followResumeMode: 'nope', pauseAudioOnPan: 'yes', pauseAudioOnSeek: 123 })`)
  assert(checks, 'AV.非法值回退 [snap,true,true]', eq([bad.followResumeMode, bad.pauseAudioOnPan, bad.pauseAudioOnSeek], ['snap', true, true]), J([bad.followResumeMode, bad.pauseAudioOnPan, bad.pauseAudioOnSeek]))
  const good = await ev(cdp, `__lrc.hydrateSettings({ followResumeMode: 'pause', pauseAudioOnPan: false, pauseAudioOnSeek: false })`)
  assert(checks, 'AV.合法值 [pause,false,false]', eq([good.followResumeMode, good.pauseAudioOnPan, good.pauseAudioOnSeek], ['pause', false, false]), J([good.followResumeMode, good.pauseAudioOnPan, good.pauseAudioOnSeek]))
}
