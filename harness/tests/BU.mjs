// harness/tests/BU.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B5），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { dragSplitter } from '../lib/gestures.mjs'

/**
 * 移动端高度分割线：窄屏存在 / 初始 50% / 拖拽实时改高度 / 双侧 35–70 夹紧 / 桌面不渲染。
 *
 * 视口与 BS / BT 一致（375x667）。所有高度都换算成主内容列（`section`）高度的
 * 比例断言——分割线只在本列内部重新分配高度，用屏幕高度算会引入 header /
 * 工具栏高度差。
 */
export default async function testBU(cdp, checks) {
  const NARROW = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }
  const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }

  /** 读一次几何：上区 / 主内容列 / 下半部 pager 高度，以及分割线是否存在。 */
  const readGeom = () =>
    ev(
      cdp,
      `(function(){
        var top = document.querySelector('[data-column-top]');
        var splitter = document.querySelector('[data-column-splitter]');
        var pager = document.querySelector('[data-mobile-pager]');
        var section = top === null ? null : top.parentElement;
        return {
          hasTop: top !== null,
          topH: top === null ? null : top.getBoundingClientRect().height,
          sectionH: section === null ? null : section.clientHeight,
          pagerH: pager === null ? null : pager.getBoundingClientRect().height,
          hasSplitter: splitter !== null,
          splitterH: splitter === null ? 0 : splitter.getBoundingClientRect().height
        };
      })()`,
    )

  // 测试卫生：清掉上一次运行残留的画布比例（此刻仍在桌面视口、MobileWorkspace
  // 未挂载），保证下面的初始占比断言从 0.5 起算，而不是继承历史拖拽值。
  await ev(cdp, `localStorage.removeItem('lrc.mobile.canvasRatio')`)

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
    // 等 matchMedia change → React 换成窄屏结构（画布 + 分割线 + 双页 pager）
    await sleep(250)

    const initial = await readGeom()
    assert(
      checks,
      'BU.a 窄屏渲染高度分割线（节点存在且占位 > 0）',
      initial.hasSplitter === true && initial.splitterH > 0,
      J(initial),
    )

    const ratio0 = initial.topH / initial.sectionH
    assert(
      checks,
      'BU.c 初始上区占比 ≈ 50%（±0.05）',
      Math.abs(ratio0 - 0.5) <= 0.05,
      J({ topH: initial.topH, sectionH: initial.sectionH, ratio: Math.round(ratio0 * 1000) / 1000 }),
    )

    // 向下拖 80px：上区高度应同步增加约 80px（说明拖动实时跟手，且松手不回弹）
    const dragged = await dragSplitter(cdp, 80)
    const afterDown = await readGeom()
    const deltaDown = afterDown.topH - initial.topH
    assert(
      checks,
      'BU.d 向下拖 80px：上区高度同步增加 ≈ 80px（±8）',
      dragged.dragged === true && Math.abs(deltaDown - 80) <= 8,
      J({ dragged, delta: Math.round(deltaDown * 100) / 100 }),
    )

    // 向上猛拖：单次目标点会被夹进视口，故连拖三次累积到边界
    let up = null
    for (let i = 0; i < 3; i += 1) up = await dragSplitter(cdp, -240)
    const afterUp = await readGeom()
    // 向下猛拖：同样连拖三次，验证下半部 pager 仍保留 30% 减固定 chrome
    for (let i = 0; i < 3; i += 1) await dragSplitter(cdp, 240)
    const afterMax = await readGeom()
    const minH = afterUp.sectionH * 0.35
    // 上区锁 0.7H 且上限减去 extras（分割线 12 + 两段 gap 8）后，
    // pager 高度 = 0.3H − 52；这里留 8px 容差覆盖亚像素与边框取整。
    const pagerLimit = afterMax.sectionH * 0.3 - 52
    assert(
      checks,
      'BU.e 双向猛拖：上区锁 35%，下半部 pager 保留 30% 减固定 chrome（±8）',
      up !== null &&
        up.dragged === true &&
        Math.abs(afterUp.topH - minH) <= 8 &&
        afterMax.pagerH !== null &&
        afterMax.pagerH >= pagerLimit - 8,
      J({
        upTopH: Math.round(afterUp.topH * 100) / 100,
        minH: Math.round(minH * 100) / 100,
        pagerH: Math.round(afterMax.pagerH * 100) / 100,
        pagerLimit: Math.round(pagerLimit * 100) / 100,
      }),
    )

    const sideEffect = await ev(
      cdp,
      `(function(){
        return { text: window.getSelection().toString(), scrollY: window.scrollY };
      })()`,
    )
    assert(
      checks,
      'BU.f 拖拽未选中文字、未触发页面滚动',
      sideEffect.text === '' && sideEffect.scrollY === 0,
      J(sideEffect),
    )

    // R5：分割线布局高仍 12px，但伪元素上下各外扩 6px，命中区 24px。
    // 取中心 x，分别在 rect.top − 5 与 rect.bottom + 5 做命中测试。
    const hotzone = await ev(
      cdp,
      `(function(){
        var s = document.querySelector('[data-column-splitter]');
        if (s === null) return { hasSplitter: false };
        var r = s.getBoundingClientRect();
        var cx = r.left + r.width / 2;
        var topHit = document.elementFromPoint(cx, r.top - 5);
        var bottomHit = document.elementFromPoint(cx, r.bottom + 5);
        var hit = function(el){ return el !== null && (el === s || s.contains(el)); };
        return {
          hasSplitter: true,
          hitTop: hit(topHit),
          hitBottom: hit(bottomHit),
          topTag: topHit === null ? null : topHit.tagName,
          bottomTag: bottomHit === null ? null : bottomHit.tagName
        };
      })()`,
    )
    assert(
      checks,
      'BU.g 分割线热区 24px：中心 x 处上下各 5px 都命中 [data-column-splitter]',
      hotzone.hasSplitter === true && hotzone.hitTop === true && hotzone.hitBottom === true,
      J(hotzone),
    )

    // 桌面端不该有这条线（否则白占 20px，还多一条抢手势的横线）
    await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
    await sleep(250)
    const desktop = await readGeom()
    assert(
      checks,
      'BU.b 桌面端不渲染高度分割线',
      desktop.hasSplitter === false,
      J(desktop),
    )
  } finally {
    // 必须还原桌面视口，否则后续组全部跑在手机视口里
    await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
    await sleep(100)
    // 二次清理：本轮拖拽已把新比例写回存储，不能留给下一次运行
    await ev(cdp, `localStorage.removeItem('lrc.mobile.canvasRatio')`)
  }
}
