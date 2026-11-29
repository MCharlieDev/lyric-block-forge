// harness/tests/AY.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { ev, sleep } from '../lib/cdp.mjs'
import { assert, reset } from '../lib/app.mjs'
import { wheelAt } from '../lib/gestures.mjs'
import { closeTo, volumePoint } from './_shared.mjs'

// AY：音量滚轮（同向累加 / 反向清零 / 跨事件保留余数 / 边界 clamp）
export default async function testAY(cdp, checks) {
  // a：0.5 → 4 次 deltaY=-50（滚轮向上）→ 每两次凑满一格 → 0.55 → 0.60（音量增大）
  await reset(cdp)
  await ev(cdp, '__lrc.setVolume(0.5)')
  let vp = await volumePoint(cdp)
  for (let i = 0; i < 4; i += 1) { await wheelAt(cdp, vp.x, vp.y, 0, -50); await sleep(20) }
  await sleep(40)
  let v = await ev(cdp, '__lrc.volume()')
  assert(checks, 'AY.a 4×(-50) → 0.60', closeTo(v, 0.6), String(v))

  // b：单次 -50 不足一格 → 音量不变
  await reset(cdp)
  await ev(cdp, '__lrc.setVolume(0.5)')
  vp = await volumePoint(cdp)
  await wheelAt(cdp, vp.x, vp.y, 0, -50)
  await sleep(40)
  v = await ev(cdp, '__lrc.volume()')
  assert(checks, 'AY.b 单次 -50 → 0.50 不变', closeTo(v, 0.5), String(v))

  // c：2×(-60) 余数保留 → 0.55；反向 +60 清零（不足一格）→ 仍 0.55；再 +60 凑满 → 0.50
  await reset(cdp)
  await ev(cdp, '__lrc.setVolume(0.5)')
  vp = await volumePoint(cdp)
  await wheelAt(cdp, vp.x, vp.y, 0, -60); await sleep(20)
  await wheelAt(cdp, vp.x, vp.y, 0, -60); await sleep(40)
  v = await ev(cdp, '__lrc.volume()')
  assert(checks, 'AY.c 2×(-60) → 0.55', closeTo(v, 0.55), String(v))
  await wheelAt(cdp, vp.x, vp.y, 0, 60); await sleep(40)
  v = await ev(cdp, '__lrc.volume()')
  assert(checks, 'AY.c 反向 +60 清零余数 → 0.55', closeTo(v, 0.55), String(v))
  await wheelAt(cdp, vp.x, vp.y, 0, 60); await sleep(40)
  v = await ev(cdp, '__lrc.volume()')
  assert(checks, 'AY.c +60 凑满 → 0.50', closeTo(v, 0.5), String(v))

  // d：上 / 下界 clamp（上界需 steps<0：deltaY 为负；下界需 steps>0：deltaY 为正）
  await reset(cdp)
  await ev(cdp, '__lrc.setVolume(0.98)')
  vp = await volumePoint(cdp)
  await wheelAt(cdp, vp.x, vp.y, 0, -100); await sleep(20)
  await wheelAt(cdp, vp.x, vp.y, 0, -100); await sleep(40)
  v = await ev(cdp, '__lrc.volume()')
  assert(checks, 'AY.d 上界 clamp → 1.0', closeTo(v, 1), String(v))
  await ev(cdp, '__lrc.setVolume(0.02)')
  await wheelAt(cdp, vp.x, vp.y, 0, 100); await sleep(20)
  await wheelAt(cdp, vp.x, vp.y, 0, 100); await sleep(40)
  v = await ev(cdp, '__lrc.volume()')
  assert(checks, 'AY.d 下界 clamp → 0.0', closeTo(v, 0), String(v))

  // e：命中体即音量 range 输入
  const hit = await ev(cdp, `__lrc.elementAt(${vp.x}, ${vp.y})`)
  assert(checks, 'AY.e 音量控件命中 INPUT', hit === 'INPUT', String(hit))
  const type = await ev(cdp, `(function(){ var e = __lrc.volumeControlEl(); return e ? e.type : null; })()`)
  assert(checks, 'AY.e type=range', type === 'range', String(type))
}
