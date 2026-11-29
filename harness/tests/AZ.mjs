// harness/tests/AZ.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev } from '../lib/cdp.mjs'
import { assert, dragBlock } from '../lib/app.mjs'
import { setView } from '../lib/gestures.mjs'
import { SNAP_GRID_ONLY, SNAP_OFF_GRID_ON, setupSnapCase, setupSnapDefault } from './_shared.mjs'

// AZ：网格吸附（仅网格贴合 / 超阈值不吸 / 总开关优先 / 视窗越界裁剪）
export default async function testAZ(cdp, checks) {
  // 每次 setupSnapCase 都会重载页面（demo 行 id 会重新生成）→ 取块 id 必须在其后
  let s = await setupSnapCase(cdp, SNAP_GRID_ONLY, 10000, 6000)
  let ids = await ev(cdp, '__lrc.ids()')
  let l0 = ids[0]
  let t0 = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]

  // a：仅网格 → 贴到 12000（落点在 8px 阈值内）
  let step = await ev(cdp, '__lrc.gridStepMs()')
  assert(checks, 'AZ.a 网格档位=1000', step === 1000, String(step))
  let dx = Math.round((12000 - t0) * s.P)
  await dragBlock(cdp, l0, dx)
  let landed = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  assert(checks, 'AZ.a 落点吸到 12000', landed === 12000, `landed=${landed} dx=${dx} P=${s.P}`)

  // b：dx=-40 超出 8px → 不吸，按像素取整落点
  s = await setupSnapCase(cdp, SNAP_GRID_ONLY, 10000, 6000)
  ids = await ev(cdp, '__lrc.ids()'); l0 = ids[0]
  t0 = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  dx = -40
  await dragBlock(cdp, l0, dx)
  landed = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  const rawB = t0 + Math.round(dx / s.P)
  assert(checks, 'AZ.b 超出阈值不吸', landed === rawB && landed !== 12000, `landed=${landed} raw=${rawB} P=${s.P}`)

  // c：默认设置（网格关）→ 同一位移不吸
  s = await setupSnapDefault(cdp, 10000, 6000)
  ids = await ev(cdp, '__lrc.ids()'); l0 = ids[0]
  t0 = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  dx = Math.round((12000 - t0) * s.P)
  await dragBlock(cdp, l0, dx)
  landed = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  const rawC = t0 + Math.round(dx / s.P)
  assert(checks, 'AZ.c 默认网格关 → 不吸', landed === rawC && landed !== 12000, `landed=${landed} raw=${rawC}`)

  // c2：仅网格、同一位移 → 吸（隔离对照，证明差异只来自 snapToGrid）
  s = await setupSnapCase(cdp, SNAP_GRID_ONLY, 10000, 6000)
  ids = await ev(cdp, '__lrc.ids()'); l0 = ids[0]
  t0 = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  dx = Math.round((12000 - t0) * s.P)
  await dragBlock(cdp, l0, dx)
  landed = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  assert(checks, 'AZ.c2 仅网格同位移 → 12000', landed === 12000, String(landed))

  // d：总开关关（分目标网格仍 true）→ 一律不吸
  s = await setupSnapCase(cdp, SNAP_OFF_GRID_ON, 10000, 6000)
  ids = await ev(cdp, '__lrc.ids()'); l0 = ids[0]
  t0 = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  dx = Math.round((12000 - t0) * s.P)
  await dragBlock(cdp, l0, dx)
  landed = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  const rawD = t0 + Math.round(dx / s.P)
  assert(checks, 'AZ.d 总开关关 → 不吸', landed === rawD && landed !== 12000, `landed=${landed} raw=${rawD}`)

  // e：越窗网格不作为候选。zoom 上限 P=0.5 → 最小窗宽≈1844ms；
  //    setView(10600,1500) 实际窗口≈[10600,12444]，12800 在窗外（裁剪），
  //    落点 12790 距 12800 仅 10ms（若 12800 是候选必吸）→ 近窗网格 12400 距 390ms 不吸
  s = await setupSnapCase(cdp, SNAP_GRID_ONLY, 10600, 1500)
  ids = await ev(cdp, '__lrc.ids()'); l0 = ids[0]
  t0 = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  step = await ev(cdp, '__lrc.gridStepMs()')
  assert(checks, 'AZ.e 网格档位=200', step === 200, String(step))
  const rightEdgeMs = s.startMs + s.W / s.P
  assert(checks, 'AZ.e 12800 在窗口右缘外', rightEdgeMs < 12800, `right=${rightEdgeMs}`)
  dx = Math.round((12790 - t0) * s.P)
  const res = await dragBlock(cdp, l0, dx)
  landed = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  const rawE = t0 + Math.round(dx / s.P)
  assert(checks, 'AZ.e 越窗 12800 不吸', landed === rawE && landed !== 12800, `landed=${landed} raw=${rawE} dx=${dx} x0=${res.x0} x1=${res.x1} P=${s.P}`)
}
