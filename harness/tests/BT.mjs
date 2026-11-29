// harness/tests/BT.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B5），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { dragSheetDown } from '../lib/gestures.mjs'

/**
 * 移动端操作面板：按钮集合 / 速率档位切换 / 音量互斥展开 / 工具栏置顶 / 拖到底关闭。
 *
 * 只断结构与文案（含展开层几何）：播放、打轴的真实副作用由其它组覆盖；
 * 缩放入口已随面板改版删除，旧 zoom-in / zoom-out 断言作废（正当红字）。
 */
export default async function testBT(cdp, checks) {
  const NARROW = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }
  const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }

  const clickIn = async (selector) =>
    ev(
      cdp,
      `(function(){
        var el = document.querySelector(${JSON.stringify(selector)});
        if (el === null) return { clicked: false };
        el.click();
        return { clicked: true };
      })()`,
    )

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
    // 等 matchMedia change → React 重渲染出底部工具栏
    await sleep(250)

    const opened = await clickIn('[data-mobile-toolbar] button[title="操作"]')
    await sleep(150)
    const parts = await ev(
      cdp,
      `(function(){
        var panel = document.querySelector('[data-operation-panel]');
        if (panel === null) return { panel: false };
        var has = function(action){ return panel.querySelector('[data-op-action="' + action + '"]') !== null; };
        var grid = panel.querySelector('[data-op-main-grid]');
        return {
          panel: true,
          actions: panel.querySelectorAll('[data-op-action]').length,
          left: has('left'),
          right: has('right'),
          up: has('up'),
          down: has('down'),
          play: has('play'),
          stamp: has('stamp'),
          rate: has('rate'),
          volumeBtn: has('volume'),
          seek: panel.querySelector('[data-op-seek]') !== null,
          mainGrid: grid !== null && grid.children.length === 3
        };
      })()`,
    )
    assert(
      checks,
      'BT.a 点「操作」打开面板：4 方向键 / 播放 / 打轴 / 速率 / 音量圆钮 / 进度条 / 三列主区齐全（缩放已删除，旧 zoom 断言作废）',
      opened.clicked === true &&
        parts.panel === true &&
        parts.actions === 8 &&
        parts.left === true &&
        parts.right === true &&
        parts.up === true &&
        parts.down === true &&
        parts.play === true &&
        parts.stamp === true &&
        parts.rate === true &&
        parts.volumeBtn === true &&
        parts.seek === true &&
        parts.mainGrid === true,
      J({ opened, parts }),
    )

    // 速率：展开 6 档 → 点 1.5x → 按钮文案变「1.5x」且菜单收起
    const rateOpen = await clickIn('[data-op-action="rate"]')
    await sleep(150)
    const rateMenu = await ev(
      cdp,
      `(function(){
        var menu = document.querySelector('[data-op-rate-menu]');
        return {
          open: menu !== null,
          chips: menu === null ? 0 : menu.querySelectorAll('[data-op-rate]').length
        };
      })()`,
    )
    const ratePick = await clickIn('[data-op-rate="1.5"]')
    await sleep(150)
    const rateAfter = await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-op-action="rate"]');
        return {
          text: btn === null ? null : btn.textContent.trim(),
          menu: document.querySelector('[data-op-rate-menu]') !== null,
          rate: __lrc.store.getState().playback.rate
        };
      })()`,
    )
    assert(
      checks,
      'BT.b 速率按钮展开 6 档；点 1.5x 后文案变「1.5x」并收起',
      rateOpen.clicked === true &&
        rateMenu.open === true &&
        rateMenu.chips === 6 &&
        ratePick.clicked === true &&
        rateAfter.text === '1.5x' &&
        rateAfter.menu === false &&
        rateAfter.rate === 1.5,
      J({ rateOpen, rateMenu, ratePick, rateAfter }),
    )
    // 还原默认速率，避免污染后续用例
    await ev(cdp, '__lrc.store.getState().setRate(1)')

    // 音量展开层：竖式滑条存在且够高；再点速率钮时两个展开层互斥
    const volumeOpen = await clickIn('[data-op-action="volume"]')
    await sleep(150)
    const volumePopover = await ev(
      cdp,
      `(function(){
        var pop = document.querySelector('[data-op-popover="volume"]');
        var slider = pop === null ? null : pop.querySelector('[data-op-volume]');
        var rect = slider === null ? null : slider.getBoundingClientRect();
        return {
          popover: pop !== null,
          slider: slider !== null,
          height: rect === null ? 0 : Math.round(rect.height),
          ratePopover: document.querySelector('[data-op-popover="rate"]') !== null
        };
      })()`,
    )
    const switchToRate = await clickIn('[data-op-action="rate"]')
    await sleep(150)
    const switched = await ev(
      cdp,
      `(function(){
        return {
          volume: document.querySelector('[data-op-popover="volume"]') !== null,
          rate: document.querySelector('[data-op-popover="rate"]') !== null
        };
      })()`,
    )
    assert(
      checks,
      'BT.e 音量圆钮展开竖式滑条（高 ≥100px）；再点速率钮后两个展开层互斥',
      volumeOpen.clicked === true &&
        volumePopover.popover === true &&
        volumePopover.slider === true &&
        volumePopover.height >= 100 &&
        volumePopover.ratePopover === false &&
        switchToRate.clicked === true &&
        switched.volume === false &&
        switched.rate === true,
      J({ volumeOpen, volumePopover, switchToRate, switched }),
    )
    // 收起展开层，避免遮挡后续的工具栏命中测试
    await clickIn('[data-op-action="rate"]')
    await sleep(120)

    // 抽屉打开时，底部工具栏必须仍可点（z-60 压在抽屉 z-50 之上）
    const toolbarHit = await ev(
      cdp,
      `(function(){
        var bar = document.querySelector('[data-mobile-toolbar]');
        if (bar === null) return { bar: false };
        var rect = bar.getBoundingClientRect();
        var hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return {
          bar: true,
          visible: rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight,
          onTop: hit !== null && bar.contains(hit)
        };
      })()`,
    )
    assert(
      checks,
      'BT.d 抽屉打开时底部工具栏仍可见，且命中测试落在工具栏内部（未被抽屉压住）',
      toolbarHit.bar === true && toolbarHit.visible === true && toolbarHit.onTop === true,
      J({ toolbarHit }),
    )

    const closed = await dragSheetDown(cdp, 500)
    const gone = await ev(
      cdp,
      `(function(){
        return {
          panel: document.querySelector('[data-sheet-panel]') !== null,
          backdrop: document.querySelector('[data-sheet-backdrop]') !== null,
          opPanel: document.querySelector('[data-operation-panel]') !== null
        };
      })()`,
    )
    assert(
      checks,
      'BT.c 拖到底部关闭：面板节点从 DOM 移除',
      closed.dragged === true && gone.panel === false && gone.backdrop === false && gone.opPanel === false,
      J({ closed, gone }),
    )
  } finally {
    // 必须还原桌面视口，否则后续组全部跑在手机视口里
    await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
    await sleep(100)
  }
}
