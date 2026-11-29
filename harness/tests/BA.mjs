// harness/tests/BA.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, dragBlock } from '../lib/app.mjs'
import { setView } from '../lib/gestures.mjs'
import { SNAP_GRID_ONLY, SNAP_LINE_ONLY, setupSnapCase } from './_shared.mjs'

// BA：吸附对齐辅助线（命中显示对齐 / 未命中隐藏 / 高度=轨道高）
export default async function testBA(cdp, checks) {
  // 每次 setupSnapCase 都会重载页面（demo 行 id 会重新生成）→ 取块 id 必须在其后
  let s = await setupSnapCase(cdp, SNAP_GRID_ONLY, 10000, 6000)
  let ids = await ev(cdp, '__lrc.ids()')
  let l0 = ids[0]
  let t0 = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]

  // a：仅网格 → 命中；抓拍辅助线可见 / 目标 / 与块左缘对齐 / 高度；松手隐藏 + 落盘
  let dx = Math.round((12000 - t0) * s.P) + 1
  await dragBlock(cdp, l0, dx, async () => {
    const vis = await ev(cdp, '__lrc.guideVisible()')
    const target = await ev(cdp, '__lrc.guideTargetMs()')
    const g = await ev(cdp, '__lrc.guideRect()')
    const b = await ev(cdp, `__lrc.rect(${J(l0)})`)
    assert(checks, 'BA.a 拖动中辅助线可见', vis === true, String(vis))
    assert(checks, 'BA.a 辅助线目标=12000', target === 12000, String(target))
    assert(checks, 'BA.a 辅助线与块左缘对齐', !!g && !!b && Math.abs(g.left - b.left) <= 1.5, `g=${g && g.left} b=${b && b.left}`)
    assert(checks, 'BA.a 辅助线高=112', !!g && Math.abs(g.height - 112) <= 1, `h=${g && g.height}`)
  })
  assert(checks, 'BA.a 松手辅助线隐藏', (await ev(cdp, '__lrc.guideVisible()')) === false, '')
  let landed = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  assert(checks, 'BA.a 落盘 12000', landed === 12000, String(landed))

  // b：仅其他行时间戳 → 吸到 l1 的时间
  s = await setupSnapCase(cdp, SNAP_LINE_ONLY, 11000, 6000)
  ids = await ev(cdp, '__lrc.ids()')
  l0 = ids[0]
  const l1 = ids[1]
  t0 = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  const t1 = (await ev(cdp, `__lrc.times(${J(l1)})`))[0]
  dx = Math.round((t1 - t0) * s.P) + 1
  await dragBlock(cdp, l0, dx, async () => {
    const vis = await ev(cdp, '__lrc.guideVisible()')
    const target = await ev(cdp, '__lrc.guideTargetMs()')
    assert(checks, 'BA.b 拖动中辅助线可见', vis === true, String(vis))
    assert(checks, 'BA.b 辅助线目标=l1 时间', target === t1, `${target} vs ${t1}`)
  })
  landed = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  assert(checks, 'BA.b 落盘 = l1 时间', landed === t1, `${landed} vs ${t1}`)

  // c：仅网格、超出阈值 → 拖动中辅助线不出现
  s = await setupSnapCase(cdp, SNAP_GRID_ONLY, 10000, 6000)
  ids = await ev(cdp, '__lrc.ids()'); l0 = ids[0]
  await dragBlock(cdp, l0, -40, async () => {
    assert(checks, 'BA.c 未命中不显示辅助线', (await ev(cdp, '__lrc.guideVisible()')) === false, '')
  })

  // d：未打轴行拖动 → 辅助线 + 松手打轴落盘
  s = await setupSnapCase(cdp, SNAP_GRID_ONLY, 0, 6000)
  // 新语义：未打轴块排在最后一块已打轴块之后（demo 行已打轴，会让占位跑到 ~29s）。
  // 这里先清空 demo 行，让「无已打轴块 → 基准 0」的退化分支生效，保持本用例「从 0 起拖到 1000」的意图与断言不变
  const demoIds = await ev(cdp, '__lrc.ids()')
  await ev(cdp, `__lrc.store.getState().removeLines(${J(demoIds)})`)
  await sleep(80)
  const blank = await ev(cdp, `__lrc.addBlank('BA辅助线')`)
  await sleep(80)
  await setView(cdp, 0, 6000)
  dx = Math.round((1000 - 0) * s.P) + 1
  await dragBlock(cdp, blank, dx, async () => {
    const vis = await ev(cdp, '__lrc.guideVisible()')
    const target = await ev(cdp, '__lrc.guideTargetMs()')
    assert(checks, 'BA.d 未打轴拖动辅助线可见', vis === true, String(vis))
    assert(checks, 'BA.d 辅助线目标=1000', target === 1000, String(target))
  })
  landed = (await ev(cdp, `__lrc.times(${J(blank)})`))[0]
  assert(checks, 'BA.d 未打轴落盘 1000', landed === 1000, String(landed))
}
