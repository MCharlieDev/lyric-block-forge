// harness/tests/BS.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B5），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { dragSheetDown } from '../lib/gestures.mjs'

/**
 * BS：移动端底部抽屉（`BottomSheet` 多档吸附 + 去遮罩）。
 *
 * 三条断言：打开后无遮罩且出现「收起」按钮；向下拖到底部松手即关闭；
 * 先拖回全展开再拖 300px，未到关闭阈值时松手吸附到三档之一
 * （用面板 `rect.top` 与页面内现算档位比对）。
 * 面板打开时默认吸附「时间轴卡片底边」档，故吸附断言前先补偿回 0 档。
 * 拖拽必须走 CDP 真实鼠标事件（见 `dragSheetDown`），合成事件无法驱动 `setPointerCapture`。
 */
export default async function testBS(cdp, checks) {
  const NARROW = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }
  const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
    // 等 matchMedia change → React 重渲染出底部工具栏
    await sleep(250)

    const opened = await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-mobile-toolbar] button[title="日志"]');
        if (btn === null) return { clicked: false };
        btn.click();
        return { clicked: true };
      })()`,
    )
    await sleep(150)
    const shown = await ev(
      cdp,
      `(function(){
        return {
          panel: document.querySelector('[data-sheet-panel]') !== null,
          backdrop: document.querySelector('[data-sheet-backdrop]') !== null,
          handle: document.querySelector('[data-sheet-handle]') !== null,
          collapse: document.querySelector('[data-sheet-collapse]') !== null
        };
      })()`,
    )
    assert(
      checks,
      'BS.a 点「日志」打开抽屉：面板 / 把手 / 收起按钮出现，无遮罩',
      opened.clicked === true &&
        shown.panel === true &&
        shown.backdrop === false &&
        shown.handle === true &&
        shown.collapse === true,
      J({ opened, shown }),
    )

    // 从全展开状态拖 500px（可见高度 < 10vh）：松手直接关闭
    const closed = await dragSheetDown(cdp, 500)
    const gone = await ev(
      cdp,
      `(function(){
        return {
          panel: document.querySelector('[data-sheet-panel]') !== null,
          backdrop: document.querySelector('[data-sheet-backdrop]') !== null,
          handle: document.querySelector('[data-sheet-handle]') !== null
        };
      })()`,
    )
    assert(
      checks,
      'BS.b 拖到底部关闭抽屉：面板 / 把手从 DOM 移除',
      closed.dragged === true && gone.panel === false && gone.backdrop === false && gone.handle === false,
      J({ closed, gone }),
    )

    // 重新打开，验证「未到关闭阈值 → 吸附到三档之一」而不是回弹到 0
    await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-mobile-toolbar] button[title="日志"]');
        if (btn === null) return { clicked: false };
        btn.click();
        return { clicked: true };
      })()`,
    )
    await sleep(150)
    // 现在打开默认吸附在「时间轴卡片底边」档（不再是全展开），先拖回 0 档，
    // 让「拖 300px 未到关闭阈值」仍从全展开起算（首轮的面板默认档契约已变）。
    const openedOffset = await ev(
      cdp,
      `(function(){
        var panel = document.querySelector('[data-sheet-panel]');
        if (panel === null) return 0;
        var bar = document.querySelector('[data-mobile-toolbar]');
        // 抽屉底边已让出工具栏：可用屏高 = innerHeight - inset
        var inset = bar === null ? 0 : Math.max(0, window.innerHeight - bar.getBoundingClientRect().top);
        var rect = panel.getBoundingClientRect();
        return Math.round(Math.max(0, rect.top - (window.innerHeight - inset - rect.height)));
      })()`,
    )
    if (openedOffset > 0) await dragSheetDown(cdp, -openedOffset)
    const snappedDrag = await dragSheetDown(cdp, 300)
    const snapped = await ev(
      cdp,
      `(function(){
        var panel = document.querySelector('[data-sheet-panel]');
        if (panel === null) return { panel: false };
        var card = document.querySelector('[data-timeline-strip]');
        var bar = document.querySelector('[data-mobile-toolbar]');
        var rect = panel.getBoundingClientRect();
        var vh = window.innerHeight;
        // 抽屉底边让出工具栏：可用屏高扣掉 inset，基准顶 = 可用高 - 面板高
        var inset = bar === null ? 0 : Math.max(0, vh - bar.getBoundingClientRect().top);
        var availableH = vh - inset;
        var baseTop = availableH - rect.height;
        var cardBottom = card === null ? null : card.getBoundingClientRect().bottom;
        var midTop = cardBottom === null ? availableH * 0.45 : cardBottom;
        var expectedTop = [
          baseTop,
          Math.max(baseTop, midTop),
          availableH * 0.7
        ];
        var minDelta = Infinity;
        for (var i = 0; i < expectedTop.length; i++) {
          var d = Math.abs(expectedTop[i] - rect.top);
          if (d < minDelta) minDelta = d;
        }
        return {
          panel: true,
          top: Math.round(rect.top * 100) / 100,
          baseTop: Math.round(baseTop * 100) / 100,
          cardBottom: cardBottom === null ? null : Math.round(cardBottom * 100) / 100,
          expectedTop: expectedTop,
          minDelta: Math.round(minDelta * 100) / 100
        };
      })()`,
    )
    assert(
      checks,
      'BS.c 拖 300px 未到关闭阈值：面板仍在并吸附到三档之一（±6px）',
      snappedDrag.dragged === true && snapped.panel === true && snapped.minDelta <= 6,
      J({ snappedDrag, snapped }),
    )

    // 用「收起 ▾」按钮清理，避免残留面板干扰后续组
    await ev(
      cdp,
      `(function(){
        var el = document.querySelector('[data-sheet-collapse]');
        if (el !== null) el.click();
        return null;
      })()`,
    )
    await sleep(200)
  } finally {
    // 必须还原桌面视口，否则后续组全部跑在手机视口里
    await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
    await sleep(100)
  }
}
