// harness/tests/BV.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B6），函数体逐字未改。
import fs from 'node:fs'
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { dragSheetDown, moveTo, pressAt, releaseAt, setView } from '../lib/gestures.mjs'
import { armPlayback, setupAudio } from '../lib/audio.mjs'

/**
 * BV · 移动端日志抽屉接入真实 LogPanel（375×667）。
 *
 * 覆盖：真实面板替换占位 / 单一滚动容器 / 表头固定 / 触屏尺寸 /
 * 筛选弹层完整可见且遮罩只盖面板（不受抽屉 transform 捕获）/ 30vh 档列表不塌陷。
 */
export default async function testBV(cdp, checks) {
  const NARROW = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }
  const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }

  // 条件轮询：替代「等一个固定时长」，条件必须是页面可观察的真实状态
  const waitFor = async (cond, timeoutMs, label) => {
    const startedAt = Date.now()
    let last = null
    while (Date.now() - startedAt < timeoutMs) {
      last = await ev(cdp, cond)
      if (last) return last
      await sleep(15)
    }
    throw new Error(`BV waitFor 超时（${label}, ${timeoutMs}ms）：${JSON.stringify(last)}`)
  }

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
    // 只等 innerWidth 不够：视口尺寸是同步生效的，移动工具栏要等 React 重渲染才出现
    await waitFor(
      `window.innerWidth === 375 && window.innerHeight === 667 && document.querySelector('[data-mobile-toolbar] button[title="日志"]') !== null`,
      2000,
      '窄屏视口 + 移动工具栏就绪',
    )

    // BV.r / BV.s：窄屏跟随比例 1.5 : 7 : 1.5（纯函数直测 + 真实播放实跑）
    const followNarrow = await ev(cdp, '__lrc.followRatios(375)')
    const followDesktop = await ev(cdp, '__lrc.followRatios(1280)')
    assert(
      checks,
      'BV.r 跟随比例按视口取值：窄屏 0.15 / 0.85，桌面 0.2 / 0.8',
      followNarrow !== null &&
        followDesktop !== null &&
        Math.abs(followNarrow.target - 0.15) < 1e-9 &&
        Math.abs(followNarrow.trigger - 0.85) < 1e-9 &&
        Math.abs(followDesktop.target - 0.2) < 1e-9 &&
        Math.abs(followDesktop.trigger - 0.8) < 1e-9,
      J({ followNarrow, followDesktop }),
    )
    await setupAudio(cdp)
    await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
    await ev(cdp, '__lrc.setFollowPaused(false)')
    await setView(cdp, 12000, 5000)
    await armPlayback(cdp, 13000)
    await ev(cdp, '__lrc.setClockMs(30000)')
    await sleep(320)
    const narrowView = await ev(cdp, '__lrc.viewInfo()')
    await ev(cdp, '__lrc.pauseAudio()')
    // 翻页落点按触发时刻的播放头（30000）量：播放头 x / 视口宽。
    // 必须用可见起点 startMs 折算（windowStartMs/EndMs 是含 overscan 的渲染窗口，跨度 ≠ 可见窗口）
    const narrowRatio =
      narrowView === null
        ? null
        : ((30000 - narrowView.startMs) * narrowView.pixelsPerMs) / narrowView.viewportWidthPx
    assert(
      checks,
      'BV.s 窄屏实跑：翻页后播放头 x / 视口宽 ≈ 0.15（±0.02）',
      narrowRatio !== null && Math.abs(narrowRatio - 0.15) <= 0.02,
      J({ narrowView, narrowRatio }),
    )

    await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-mobile-toolbar] button[title="日志"]');
        if (btn === null) return false;
        btn.click();
        return true;
      })()`,
    )
    await waitFor(`document.querySelector('[data-sheet-panel]') !== null`, 2000, '日志抽屉出现')

    const structure = await ev(
      cdp,
      `(function(){
        var panel = document.querySelector('[data-sheet-panel]');
        return {
          panel: panel !== null,
          sheetRoot: panel === null ? false : panel.querySelector('[data-log-variant="sheet"]') !== null,
          header: panel === null ? false : panel.querySelector('[data-log-header]') !== null,
          selectAll: panel === null ? false : panel.querySelector('[data-select-all]') !== null,
          filterToggle: panel === null ? false : panel.querySelector('[data-log-filter-toggle]') !== null,
          tabs: panel === null ? 0 : panel.querySelectorAll('nav button').length,
          placeholder: (panel === null ? '' : panel.innerText).indexOf('日志面板内容（开发中）') >= 0,
          backdrop: document.querySelector('[data-sheet-backdrop]') !== null
        };
      })()`,
    )
    assert(
      checks,
      'BV.a 日志抽屉渲染真实面板：sheet 根 / 头部 / 全选 / 筛选 / 5 页签齐全，占位文案消失，无 data-sheet-backdrop',
      structure.panel === true &&
        structure.sheetRoot === true &&
        structure.header === true &&
        structure.selectAll === true &&
        structure.filterToggle === true &&
        structure.tabs === 5 &&
        structure.placeholder === false &&
        structure.backdrop === false,
      J(structure),
    )

    const scroll = await ev(
      cdp,
      `(function(){
        var body = document.querySelector('[data-sheet-body]');
        var list = document.querySelector('[data-log-list]');
        if (body === null || list === null) return null;
        return {
          bodyOverflowY: getComputedStyle(body).overflowY,
          bodyScroll: body.scrollHeight,
          bodyClient: body.clientHeight,
          listOverflowY: getComputedStyle(list).overflowY,
          listScroll: list.scrollHeight,
          listClient: list.clientHeight
        };
      })()`,
    )
    assert(
      checks,
      'BV.b 单一滚动容器：列表 overflow-y:auto 且内容溢出，抽屉内容区不自滚',
      scroll !== null &&
        scroll.listOverflowY === 'auto' &&
        scroll.listScroll > scroll.listClient &&
        scroll.bodyScroll <= scroll.bodyClient + 1,
      J(scroll),
    )

    const headerFixed = await ev(
      cdp,
      `(function(){
        var list = document.querySelector('[data-log-list]');
        var header = document.querySelector('[data-log-header]');
        var tabs = document.querySelector('[data-sheet-panel] nav');
        if (list === null || header === null) return null;
        var before = header.getBoundingClientRect().top;
        list.scrollTop = 220;
        var applied = list.scrollTop;
        var after = header.getBoundingClientRect().top;
        var tabTop = tabs === null ? null : tabs.getBoundingClientRect().top;
        list.scrollTop = 0;
        return { before: before, after: after, applied: applied, tabTop: tabTop };
      })()`,
    )
    assert(
      checks,
      'BV.c 表头固定：列表滚动 220px 后 [data-log-header] 与页签的 top 不变（±1px）',
      headerFixed !== null &&
        headerFixed.applied > 100 &&
        Math.abs(headerFixed.after - headerFixed.before) <= 1 &&
        headerFixed.tabTop !== null &&
        headerFixed.tabTop >= 0,
      J(headerFixed),
    )

    // BV.h：抽屉底边必须停在工具栏顶边，两者不重叠（全展开态）
    const insetLock = await ev(
      cdp,
      `(function(){
        var panel = document.querySelector('[data-sheet-panel]');
        var bar = document.querySelector('[data-mobile-toolbar]');
        if (panel === null || bar === null) return null;
        var pr = panel.getBoundingClientRect();
        var tr = bar.getBoundingClientRect();
        return {
          panelTop: pr.top,
          panelBottom: pr.bottom,
          toolbarTop: tr.top,
          toolbarBottom: tr.bottom,
          gap: Math.round((tr.top - pr.bottom) * 100) / 100,
          overlap: pr.bottom > tr.top + 1 && pr.top < tr.bottom,
          innerHeight: window.innerHeight
        };
      })()`,
    )
    assert(
      checks,
      'BV.h 日志抽屉全展开：面板底边 <= 工具栏顶边 +1，两者不相交',
      insetLock !== null && insetLock.panelBottom <= insetLock.toolbarTop + 1 && insetLock.overlap === false,
      J(insetLock),
    )

    // BV.i：列表滚到底后最后一行必须完整露在面板内，且该行中心命中行元素（不是工具栏）
    const lastRow = await ev(
      cdp,
      `(function(){
        var list = document.querySelector('[data-log-list]');
        var panel = document.querySelector('[data-sheet-panel]');
        var bar = document.querySelector('[data-mobile-toolbar]');
        if (list === null || panel === null) return null;
        list.scrollTop = list.scrollHeight;
        var rows = list.querySelectorAll('li');
        if (rows.length === 0) return null;
        var row = rows[rows.length - 1];
        var rb = row.getBoundingClientRect();
        var pr = panel.getBoundingClientRect();
        var hit = document.elementFromPoint(
          Math.round(rb.left + rb.width / 2),
          Math.round(rb.top + rb.height / 2)
        );
        var scrollTop = list.scrollTop;
        var maxScroll = list.scrollHeight - list.clientHeight;
        list.scrollTop = 0;
        return {
          rows: rows.length,
          scrollTop: scrollTop,
          maxScroll: maxScroll,
          rowTop: rb.top,
          rowBottom: rb.bottom,
          panelBottom: pr.bottom,
          hitInRow: hit !== null && row.contains(hit),
          hitInToolbar: hit !== null && bar !== null && bar.contains(hit),
          hitTag: hit === null ? null : hit.tagName
        };
      })()`,
    )
    assert(
      checks,
      'BV.i 日志列表滚到底：最后一行底边 <= 面板底边 +1，行中心命中行元素（非工具栏）',
      lastRow !== null &&
        lastRow.scrollTop > 0 &&
        lastRow.rowBottom <= lastRow.panelBottom + 1 &&
        lastRow.hitInRow === true &&
        lastRow.hitInToolbar === false,
      J(lastRow),
    )

    const sizes = await ev(
      cdp,
      `(function(){
        function box(sel) {
          var el = document.querySelector(sel);
          if (el === null) return null;
          var b = el.getBoundingClientRect();
          return { w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10, top: b.top };
        }
        var rowBox = document.querySelector('[data-log-list] input[type=checkbox]');
        var rb = rowBox === null ? null : rowBox.getBoundingClientRect();
        return {
          rowCheckbox: rb === null ? null : { w: rb.width, h: rb.height },
          selectAll: box('[data-select-all]'),
          undo: box('[data-undo-last]'),
          tab: box('[data-sheet-panel] nav button'),
          filter: box('[data-log-filter-toggle]'),
          header: box('[data-log-header]')
        };
      })()`,
    )
    assert(
      checks,
      'BV.d 触屏尺寸：行/全选 checkbox ≥16，撤销 ≥30 高，页签 ≥30 高，筛选 ≥32 高',
      sizes.rowCheckbox !== null &&
        sizes.rowCheckbox.w >= 16 &&
        sizes.rowCheckbox.h >= 16 &&
        sizes.selectAll !== null &&
        sizes.selectAll.w >= 16 &&
        sizes.undo !== null &&
        sizes.undo.h >= 30 &&
        sizes.tab !== null &&
        sizes.tab.h >= 30 &&
        sizes.filter !== null &&
        sizes.filter.h >= 32,
      J(sizes),
    )

    // BV.u：日志抽屉「药丸底边 → 首个页签顶边」= 12px（±2），且把手容器底边 → 页签顶边 <= 12
    const logTabGap = await ev(
      cdp,
      `(function(){
         var handle = document.querySelector('[data-sheet-handle]');
         var pill = handle === null ? null : handle.firstElementChild;
         var tab = document.querySelector('[data-sheet-panel] nav button');
         if (pill === null || tab === null) return null;
         var p = pill.getBoundingClientRect();
         var h = handle.getBoundingClientRect();
         var t = tab.getBoundingClientRect();
         return {
           pillToTab: t.top - p.bottom,
           handleToTab: t.top - h.bottom,
           pillBottom: p.bottom,
           handleBottom: h.bottom,
           tabTop: t.top
         };
       })()`,
    )
    assert(
      checks,
      'BV.u 日志抽屉药丸底边 → 首个页签顶边 = 12px（10~14），把手容器底边 → 页签顶边 <= 12',
      logTabGap !== null &&
        logTabGap.pillToTab >= 10 &&
        logTabGap.pillToTab <= 14 &&
        logTabGap.handleToTab <= 12,
      J(logTabGap),
    )

    await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-log-filter-toggle]');
        if (btn === null) return false;
        btn.click();
        return true;
      })()`,
    )
    await waitFor(`document.querySelector('[data-log-filter-popover]') !== null`, 2000, '筛选浮层出现')
    const popover = await ev(
      cdp,
      `(function(){
        var pop = document.querySelector('[data-log-filter-popover]');
        var panel = document.querySelector('[data-sheet-panel]');
        var sheet = panel === null ? null : panel.querySelector('[data-log-variant="sheet"]');
        if (pop === null || panel === null || sheet === null) return null;
        var p = pop.getBoundingClientRect();
        var pr = panel.getBoundingClientRect();
        var sr = sheet.getBoundingClientRect();
        var mask = sheet.querySelector('button[aria-label="关闭筛选"]');
        var mr = mask === null ? null : mask.getBoundingClientRect();
        var probe = document.elementFromPoint(20, Math.max(1, Math.round(pr.top) - 12));
        return {
          top: p.top,
          bottom: p.bottom,
          left: p.left,
          right: p.right,
          viewportH: window.innerHeight,
          viewportW: window.innerWidth,
          panelTop: pr.top,
          panelWidth: pr.width,
          sheetTop: sr.top,
          sheetWidth: sr.width,
          mask: mr === null
            ? null
            : {
                top: mr.top,
                bottom: mr.bottom,
                width: mr.width,
                position: getComputedStyle(mask).position
              },
          probeIsMask: mask !== null && probe === mask
        };
      })()`,
    )
    assert(
      checks,
      'BV.e 筛选弹层完整落在视口内；遮罩为 absolute 且只盖日志面板内容区（面板上方探针不命中遮罩）',
      popover !== null &&
        popover.top >= 0 &&
        popover.left >= 0 &&
        popover.bottom <= popover.viewportH &&
        popover.right <= popover.viewportW &&
        popover.mask !== null &&
        popover.mask.position === 'absolute' &&
        Math.abs(popover.mask.top - popover.sheetTop) <= 2 &&
        popover.mask.width <= popover.sheetWidth + 2 &&
        popover.probeIsMask === false,
      J(popover),
    )

    // 关弹层 → 拖到 30vh 档，验证列表不塌陷、头部仍可见
    // 拖拽距离取 380：抽屉让出工具栏后档位整体下移（253 / 349），300 会落在两档
    // 中间并吸附到「卡片底边」档，测不到 30vh。
    await ev(
      cdp,
      `(function(){
        var mask = document.querySelector('[data-sheet-panel] button[aria-label="关闭筛选"]');
        if (mask !== null) mask.click();
        return true;
      })()`,
    )
    await waitFor(`document.querySelector('[data-log-filter-popover]') === null`, 2000, '筛选浮层关闭')
    const snapped = await dragSheetDown(cdp, 380)
    const low = await ev(
      cdp,
      `(function(){
        var panel = document.querySelector('[data-sheet-panel]');
        var list = document.querySelector('[data-log-list]');
        var header = document.querySelector('[data-log-header]');
        if (panel === null || list === null || header === null) return null;
        var pr = panel.getBoundingClientRect();
        var hr = header.getBoundingClientRect();
        var lr = list.getBoundingClientRect();
        var listVisible = Math.max(0, Math.min(lr.bottom, window.innerHeight) - Math.max(lr.top, 0));
        return {
          panelTop: pr.top,
          panelBottom: pr.bottom,
          listH: list.clientHeight,
          listTop: lr.top,
          listBottom: lr.bottom,
          listVisible: listVisible,
          headerTop: hr.top,
          headerVisible: hr.top >= 0 && hr.bottom <= window.innerHeight
        };
      })()`,
    )
    assert(
      checks,
      'BV.f 拖到 30vh 档：列表屏内可见高度仍 >40px，日志头部仍完整可见',
      snapped.dragged === true &&
        low !== null &&
        low.panelTop > 400 &&
        low.listVisible > 40 &&
        low.headerVisible === true,
      J({ snapped, low }),
    )

    // BV.g：底栏按钮二次点击收起 + 两个抽屉互斥 + 重开仍全展开
    const clickToolbar = async (title) =>
      ev(
        cdp,
        `(function(){
          var btn = document.querySelector('[data-mobile-toolbar] button[title="${title}"]');
          if (btn === null) return false;
          btn.click();
          return true;
        })()`,
      )

    // 先让 30vh 档的同一实例通过按钮收起，避免复用旧位移
    await clickToolbar('日志')
    await sleep(250) // 抽屉收起是 CSS 过渡，需等动画走完再点下一次

    await clickToolbar('日志')
    await sleep(250) // 抽屉展开是 CSS 过渡，firstTop 必须在动画结束后取样
    const firstTop = await ev(
      cdp,
      `(function(){
        var p = document.querySelector('[data-sheet-panel]');
        return p === null ? null : p.getBoundingClientRect().top;
      })()`,
    )

    await clickToolbar('日志')
    await waitFor(`document.querySelector('[data-sheet-panel]') === null`, 2000, '按钮收起抽屉')
    const closedByButton = await ev(cdp, `document.querySelector('[data-sheet-panel]') === null`)

    await clickToolbar('日志')
    await sleep(250) // 抽屉重开是 CSS 过渡，reopenedTop 必须在动画结束后取样
    const reopenedTop = await ev(
      cdp,
      `(function(){
        var p = document.querySelector('[data-sheet-panel]');
        return p === null ? null : p.getBoundingClientRect().top;
      })()`,
    )

    await clickToolbar('操作')
    await waitFor(
      `(function(){
        var op = document.querySelector('[data-mobile-page="op"]');
        return op !== null &&
          op.getAttribute('aria-hidden') === 'false' &&
          document.querySelector('[data-log-variant="sheet"]') === null;
      })()`,
      2000,
      '切到操作页并关闭日志抽屉',
    )
    const switched = await ev(
      cdp,
      `(function(){
        var op = document.querySelector('[data-mobile-page="op"]');
        return {
          logGone: document.querySelector('[data-log-variant="sheet"]') === null,
          opPanel: document.querySelector('[data-operation-panel]') !== null,
          opVisible: op !== null && op.getAttribute('aria-hidden') === 'false',
          sheets: document.querySelectorAll('[data-sheet-panel]').length
        };
      })()`,
    )
    assert(
      checks,
      'BV.g 底栏按钮二次点击收起：再点日志移除面板 / 第三次重开仍全展开（top 误差 <=1px）/ 日志开着点操作：抽屉关闭并切到页 1',
      firstTop !== null &&
        closedByButton === true &&
        reopenedTop !== null &&
        Math.abs(reopenedTop - firstTop) <= 1 &&
        switched.logGone === true &&
        switched.opPanel === true &&
        switched.opVisible === true &&
        switched.sheets === 0,
      J({ firstTop, closedByButton, reopenedTop, switched }),
    )

    // BV.t：口径迁移——操作面板不再走抽屉，操作页里没有药丸把手；
    // 12px 抽屉间距契约由 BV.u 在日志抽屉继续覆盖，这里改锁 R2 落地的
    // [data-operation-panel] 根 paddingTop（Tailwind pt-2 = 8px）。
    const opPad = await ev(
      cdp,
      `(function(){
        var panel = document.querySelector('[data-operation-panel]');
        if (panel === null) return null;
        return { paddingTop: getComputedStyle(panel).paddingTop };
      })()`,
    )
    assert(
      checks,
      'BV.t 操作页面板根 paddingTop = 8px（pt-2 契约；12px 抽屉间距由 BV.u 覆盖）',
      opPad !== null && opPad.paddingTop === '8px',
      J(opPad),
    )

    // BV.j / BV.k：槽位裁切 —— 下滑超出可用区的部分被槽位裁掉，可见底边永不越过工具栏顶边
    const readSheetGeo = async () =>
      ev(
        cdp,
        `(function(){
          var panel = document.querySelector('[data-sheet-panel]');
          var slot = document.querySelector('[data-sheet-slot]');
          var bar = document.querySelector('[data-mobile-toolbar]');
          var handle = document.querySelector('[data-sheet-handle]');
          if (panel === null || slot === null || bar === null) return null;
          var pr = panel.getBoundingClientRect();
          var sr = slot.getBoundingClientRect();
          var tr = bar.getBoundingClientRect();
          var hr = handle === null ? null : handle.getBoundingClientRect();
          var visibleTop = Math.max(pr.top, sr.top);
          var visibleBottom = Math.min(pr.bottom, sr.bottom);
          return {
            panelTop: pr.top,
            panelBottom: pr.bottom,
            slotTop: sr.top,
            slotBottom: sr.bottom,
            toolbarTop: tr.top,
            toolbarBottom: tr.bottom,
            visibleBottom: visibleBottom,
            visibleHeight: Math.max(0, visibleBottom - visibleTop),
            handleBottom: hr === null ? null : hr.bottom,
            handleVisibleBottom: hr === null ? null : Math.min(hr.bottom, sr.bottom)
          };
        })()`,
      )
    const handleCenter = () =>
      ev(
        cdp,
        `(function(){
          var el = document.querySelector('[data-sheet-handle]');
          if (el === null) return null;
          var b = el.getBoundingClientRect();
          return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
        })()`,
      )

    // BV.g 已切到操作页且日志抽屉已关；这里重新打开日志抽屉（defaultStop = full），
    // 取得全展开基准
    await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-sheet-collapse]');
        if (btn !== null) btn.click();
        return true;
      })()`,
    )
    await sleep(250) // 抽屉收起是 CSS 过渡，等动画结束再重开
    await clickToolbar('日志')
    await sleep(350) // 抽屉展开是 CSS 过渡，全展开几何必须在动画结束后取样

    const stopSamples = []
    stopSamples.push(await readSheetGeo()) // 全展开

    // 手动拖到 200px 处并**按住采样**（松手会吸附，测不到中间位置）
    const holdPoint = await handleCenter()
    if (holdPoint !== null) {
      await pressAt(cdp, holdPoint.x, holdPoint.y)
      await sleep(30)
      for (let i = 1; i <= 4; i += 1) {
        await moveTo(cdp, holdPoint.x, holdPoint.y + (200 * i) / 4)
        await sleep(25)
      }
      stopSamples.push(await readSheetGeo()) // 手动 200px
      await releaseAt(cdp, holdPoint.x, holdPoint.y + 200)
      await sleep(350) // 松手吸附是 CSS 过渡，必须等回弹结束再取样
    }
    stopSamples.push(await readSheetGeo()) // 松手吸附到卡片底边档（200 的最近档）
    // mid ≈ 253、low ≈ 349，再拖 96 落到 30vh 档
    await dragSheetDown(cdp, 96)
    stopSamples.push(await readSheetGeo())

    assert(
      checks,
      'BV.j 槽位裁切：全展开 / 手动 200px / 卡片底边档 / 30vh，面板可见底边 <= 工具栏顶边 +0.5，槽位底边 = 工具栏顶边',
      stopSamples.length === 4 &&
        stopSamples.every(
          (s) =>
            s !== null &&
            s.visibleBottom <= s.toolbarTop + 0.5 &&
            Math.abs(s.slotBottom - s.toolbarTop) <= 0.5,
        ),
      J(stopSamples),
    )

    // BV.k：从 30vh 档继续下滑到底：可见高度单调递减，把手可见底边始终 <= 工具栏顶边
    const tailPoint = await handleCenter()
    const heightSamples = []
    const handleSamples = []
    let lastTailGeo = null
    if (tailPoint !== null) {
      await pressAt(cdp, tailPoint.x, tailPoint.y)
      await sleep(30)
      for (let i = 1; i <= 4; i += 1) {
        await moveTo(cdp, tailPoint.x, tailPoint.y + 40 * i)
        await sleep(25)
        const geo = await readSheetGeo()
        if (geo !== null) {
          lastTailGeo = geo
          heightSamples.push(Math.round(geo.visibleHeight * 100) / 100)
          handleSamples.push(geo.handleVisibleBottom)
        }
      }
      await releaseAt(cdp, tailPoint.x, tailPoint.y + 160)
      await sleep(350) // 松手吸附是 CSS 过渡，必须等回弹结束再取样
    }
    let monotonic = heightSamples.length === 4
    for (let i = 1; i < heightSamples.length; i += 1) {
      if (heightSamples[i] > heightSamples[i - 1] + 0.5) monotonic = false
    }
    assert(
      checks,
      'BV.k 拖到底：面板可见高度单调递减，把手可见底边 <= 工具栏顶边 +0.5',
      monotonic &&
        heightSamples[heightSamples.length - 1] < heightSamples[0] &&
        lastTailGeo !== null &&
        handleSamples.length === heightSamples.length &&
        handleSamples.every((h) => h !== null && h <= lastTailGeo.toolbarTop + 0.5),
      J({ heightSamples, handleSamples, toolbarTop: lastTailGeo && lastTailGeo.toolbarTop }),
    )

    // BV.l / BV.m / BV.n：打轴按钮统一走 stampAtCursor（与空格同口径）
    // 摆好当前行 / 字级游标 / 播放头后，真实点击移动端「操作」抽屉里的打轴按钮。
    const closeAnySheet = async () => {
      await ev(
        cdp,
        `(function(){
          var btn = document.querySelector('[data-sheet-collapse]');
          if (btn !== null) btn.click();
          return true;
        })()`,
      )
      await waitFor(`document.querySelector('[data-sheet-panel]') === null`, 2000, '抽屉收起')
    }
    // R3a 起「操作」是切页而不是弹抽屉：点歌词行前必须先把 pager 切回页 0，
    // 否则页 0 处于 aria-hidden + pointer-events-none，行元素点不中。
    const goLyricsPage = async () => {
      await clickToolbar('歌词')
      await sleep(250) // 切页是 CSS 过渡，等页 0 就位再取行坐标
    }
    // 歌词列表行的点击点：按 visibleIds 下标定位；行可能被滚出可视区，先滚动居中
    const lyricRowPoint = async (lineId, visibleList) => {
      const index = visibleList.indexOf(lineId)
      if (index < 0) return null
      const scrolled = await ev(
        cdp,
        `(function(){
          var heads = [].slice.call(document.querySelectorAll('h2'));
          var head = null;
          for (var i = 0; i < heads.length; i += 1) {
            if ((heads[i].textContent || '').trim() === '歌词块') { head = heads[i]; break; }
          }
          if (head === null) return false;
          var panel = head.closest('header').parentElement;
          var rows = [].slice.call(panel.querySelectorAll('li [role="button"]'));
          var el = rows[${index}];
          if (el === undefined) return false;
          el.scrollIntoView({ block: 'center', inline: 'nearest' });
          return true;
        })()`,
      )
      if (scrolled !== true) return null
      await sleep(120) // scrollIntoView 触发平滑滚动，等滚动动画落定后再取行位置
      return ev(
        cdp,
        `(function(){
          var heads = [].slice.call(document.querySelectorAll('h2'));
          var head = null;
          for (var i = 0; i < heads.length; i += 1) {
            if ((heads[i].textContent || '').trim() === '歌词块') { head = heads[i]; break; }
          }
          if (head === null) return null;
          var panel = head.closest('header').parentElement;
          var rows = [].slice.call(panel.querySelectorAll('li [role="button"]'));
          var el = rows[${index}];
          if (el === undefined) return null;
          var r = el.getBoundingClientRect();
          var x = Math.round(r.left + r.width / 2);
          var y = Math.round(r.top + r.height / 2);
          var hit = document.elementFromPoint(x, y);
          return { x: x, y: y, hit: hit !== null && (hit === el || el.contains(hit)) };
        })()`,
      )
    }
    const clickLyricRow = async (lineId, visibleList) => {
      const point = await lyricRowPoint(lineId, visibleList)
      if (point === null || point.hit !== true) return { clicked: false, point }
      await pressAt(cdp, point.x, point.y)
      await sleep(20)
      await releaseAt(cdp, point.x, point.y)
      await waitFor(`__lrc.sel().activeLineId === ${J(lineId)}`, 2000, '行点击生效')
      return { clicked: true, point }
    }
    // 「操作」抽屉里的打轴按钮：真实点击 + 命中检测（被裁掉 / 被遮住时直接暴露）
    const clickStampButton = async () => {
      const point = await ev(
        cdp,
        `(function(){
          var el = document.querySelector('[data-op-action="stamp"]');
          if (el === null) return null;
          var r = el.getBoundingClientRect();
          var x = Math.round(r.left + r.width / 2);
          var y = Math.round(r.top + r.height / 2);
          var hit = document.elementFromPoint(x, y);
          return { x: x, y: y, top: r.top, bottom: r.bottom, hit: hit !== null && (hit === el || el.contains(hit)) };
        })()`,
      )
      if (point === null || point.hit !== true) return { clicked: false, point }
      const stampLogBefore = await ev(cdp, '__lrc.logLen()')
      await pressAt(cdp, point.x, point.y)
      await sleep(20)
      await releaseAt(cdp, point.x, point.y)
      await waitFor(`__lrc.logLen() > ${stampLogBefore}`, 2000, '打轴日志 +1')
      return { clicked: true, point }
    }
    const cursorEq = (a, b) =>
      a === null || b === null ? a === b : a.lineId === b.lineId && a.wordIndex === b.wordIndex

    const idsForStamp = await ev(cdp, '__lrc.ids()')
    const visibleForStamp = await ev(cdp, '__lrc.visibleIds()')
    const sl0 = idsForStamp[0]
    const sl1 = idsForStamp[1]
    const sl0Next = visibleForStamp[visibleForStamp.indexOf(sl0) + 1] ?? null
    const sl1Next = visibleForStamp[visibleForStamp.indexOf(sl1) + 1] ?? null

    // BV.l：有字级行，游标停在第 2 字 → 只打该字；行级逐项不变；游标按规则顺延
    await closeAnySheet()
    await goLyricsPage()
    const rowL = await clickLyricRow(sl0, visibleForStamp)
    const cursorAfterRowL = await ev(cdp, '__lrc.wordCursor()')
    // 新不变量：行级 = min(全部字级)。demo 基线行首 12120 > 首字 12008，
    // 先按不变量写一次首字把行级修平，保证本用例「行级逐项不变」的前提成立。
    const wordsLPre = await ev(cdp, `__lrc.wordTimes(${J(sl0)})`)
    if (Array.isArray(wordsLPre) && wordsLPre[0] !== null) {
      await ev(cdp, `__lrc.store.getState().stampWordAt(${J(sl0)}, 0, ${wordsLPre[0]})`)
      await sleep(40)
    }
    const timesLBefore = await ev(cdp, `__lrc.times(${J(sl0)})`)
    const X_L = 14000
    await ev(cdp, `__lrc.store.getState().setWordCursor(${J(sl0)}, 1)`)
    await ev(cdp, `__lrc.store.getState().setPlayhead(${X_L})`)
    await clickToolbar('操作')
    await sleep(350) // 操作抽屉展开是 CSS 过渡，按钮位置必须在动画结束后取样
    const stampL = await clickStampButton()
    const wordsL = await ev(cdp, `__lrc.wordTimes(${J(sl0)})`)
    const timesLAfter = await ev(cdp, `__lrc.times(${J(sl0)})`)
    const cursorL = await ev(cdp, '__lrc.wordCursor()')
    const selL = await ev(cdp, '__lrc.sel()')
    const nextWordsL = sl0Next === null ? null : await ev(cdp, `__lrc.wordTimes(${J(sl0Next)})`)
    const wordCountL = wordsL === null ? 0 : wordsL.length
    const expectedCursorL =
      wordCountL > 2
        ? { lineId: sl0, wordIndex: 2 }
        : sl0Next !== null && nextWordsL !== null && nextWordsL.length > 0
          ? { lineId: sl0Next, wordIndex: 0 }
          : null
    const expectedActiveL = wordCountL > 2 ? sl0 : sl0Next
    assert(
      checks,
      'BV.l 打轴按钮（有字级 + 游标在第 2 字）：只写该字时间、行级逐项不变、游标顺延',
      rowL.clicked === true &&
        cursorAfterRowL !== null &&
        cursorAfterRowL.lineId === sl0 &&
        cursorAfterRowL.wordIndex === 0 &&
        stampL.clicked === true &&
        wordsL !== null &&
        wordsL[1] === X_L &&
        J(timesLAfter) === J(timesLBefore) &&
        cursorEq(cursorL, expectedCursorL) &&
        selL.activeLineId === expectedActiveL,
      J({
        rowClicked: rowL.clicked,
        cursorAfterRow: cursorAfterRowL,
        wordCount: wordCountL,
        wordTimes: wordsL,
        stampClicked: stampL.clicked,
        stampPoint: stampL.point,
        timesBefore: timesLBefore,
        timesAfter: timesLAfter,
        cursorAfter: cursorL,
        expectedCursor: expectedCursorL,
        activeLineId: selL.activeLineId,
        expectedActive: expectedActiveL,
        X: X_L,
      }),
    )

    // BV.m：有字级行但游标为空 → 从首字开始；行级逐项不变
    await closeAnySheet()
    await goLyricsPage()
    const rowM = await clickLyricRow(sl0, visibleForStamp)
    const selMBefore = await ev(cdp, '__lrc.sel()')
    const timesMBefore = await ev(cdp, `__lrc.times(${J(sl0)})`)
    const X_M = 15000
    await ev(cdp, `__lrc.store.getState().setWordCursor(null)`)
    await ev(cdp, `__lrc.store.getState().setPlayhead(${X_M})`)
    await clickToolbar('操作')
    await sleep(350) // 操作抽屉展开是 CSS 过渡，按钮位置必须在动画结束后取样
    const stampM = await clickStampButton()
    const wordsM = await ev(cdp, `__lrc.wordTimes(${J(sl0)})`)
    const timesMAfter = await ev(cdp, `__lrc.times(${J(sl0)})`)
    const cursorM = await ev(cdp, '__lrc.wordCursor()')
    assert(
      checks,
      'BV.m 打轴按钮（游标为空）：从首字开始、只写第 1 字时间、行级逐项不变',
      rowM.clicked === true &&
        selMBefore.activeLineId === sl0 &&
        stampM.clicked === true &&
        wordsM !== null &&
        wordsM[0] === X_M &&
        J(timesMAfter) === J(timesMBefore) &&
        cursorM !== null &&
        cursorM.lineId === sl0 &&
        cursorM.wordIndex === 1,
      J({
        rowClicked: rowM.clicked,
        wordTimes: wordsM,
        stampClicked: stampM.clicked,
        stampPoint: stampM.point,
        timesBefore: timesMBefore,
        timesAfter: timesMAfter,
        cursorAfter: cursorM,
        X: X_M,
      }),
    )

    // BV.n：无字级行 → 完全走行级路径（时间 +1、值为播放头、选区跳到下一可见行）
    await closeAnySheet()
    await goLyricsPage()
    const rowN = await clickLyricRow(sl1, visibleForStamp)
    const selNBefore = await ev(cdp, '__lrc.sel()')
    // 先把行级清空：manual-timestamp 的 absolute 写 index 0（覆盖，不追加），
    // 只有「未打轴行」才会出现长度 +1 的补打路径
    await ev(cdp, `__lrc.store.getState().clearLineTime(${J(sl1)})`)
    const timesNBefore = await ev(cdp, `__lrc.times(${J(sl1)})`)
    const X_N = 16000
    await ev(cdp, `__lrc.store.getState().setPlayhead(${X_N})`)
    await clickToolbar('操作')
    await sleep(350) // 操作抽屉展开是 CSS 过渡，按钮位置必须在动画结束后取样
    const stampN = await clickStampButton()
    const timesNAfter = await ev(cdp, `__lrc.times(${J(sl1)})`)
    const selNAfter = await ev(cdp, '__lrc.sel()')
    assert(
      checks,
      'BV.n 打轴按钮（无字级行）：行级时间 +1、值为播放头、选区跳到下一可见行',
      rowN.clicked === true &&
        selNBefore.activeLineId === sl1 &&
        stampN.clicked === true &&
        timesNAfter.length === timesNBefore.length + 1 &&
        timesNAfter[timesNAfter.length - 1] === X_N &&
        selNAfter.activeLineId === sl1Next,
      J({
        rowClicked: rowN.clicked,
        stampClicked: stampN.clicked,
        stampPoint: stampN.point,
        timesBefore: timesNBefore,
        timesAfter: timesNAfter,
        activeBefore: selNBefore.activeLineId,
        activeAfter: selNAfter.activeLineId,
        expectedActive: sl1Next,
        X: X_N,
      }),
    )

    // BV.o / BV.p / BV.q：滚动视口高度跟随可见区（data-sheet-body 固定高 = 面板高 − dragY − 把手高）
    const SHOT_DIR = 'harness/.tmp/shots-sheet-scroll'
    // 留档截图：375×667 三档各一张，用于人工确认最低档也能滚到最后一条
    const shoot = async (name) => {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
      fs.mkdirSync(SHOT_DIR, { recursive: true })
      fs.writeFileSync(`${SHOT_DIR}/${name}.png`, Buffer.from(data, 'base64'))
    }
    /**
     * 读抽屉滚动几何：body 高度 / 把手高 / 当前 dragY（由 computed transform 反解）/
     * 列表滚到底后最后一行的底边与指针命中。列表会在读取时被滚到最底，供可达性断言。
     */
    const readScrollGeo = async () =>
      ev(
        cdp,
        `(function(){
          var panel = document.querySelector('[data-sheet-panel]');
          var slot = document.querySelector('[data-sheet-slot]');
          var bar = document.querySelector('[data-mobile-toolbar]');
          var body = document.querySelector('[data-sheet-body]');
          var list = document.querySelector('[data-log-list]');
          var handle = document.querySelector('[data-sheet-handle]');
          if (panel === null || slot === null || bar === null || body === null || list === null) return null;
          var pr = panel.getBoundingClientRect();
          var sr = slot.getBoundingClientRect();
          var tr = bar.getBoundingClientRect();
          var br = body.getBoundingClientRect();
          var headerH = handle === null || handle.parentElement === null ? 0 : handle.parentElement.offsetHeight;
          var transform = getComputedStyle(panel).transform;
          var dragY = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
          list.scrollTop = list.scrollHeight;
          var rows = list.querySelectorAll('li');
          var row = rows.length === 0 ? null : rows[rows.length - 1];
          var rb = row === null ? null : row.getBoundingClientRect();
          var hit = row === null ? null : document.elementFromPoint(
            Math.round(rb.left + rb.width / 2),
            Math.round(rb.top + rb.height / 2)
          );
          return {
            panelH: pr.height,
            panelTop: pr.top,
            panelBottom: pr.bottom,
            slotBottom: sr.bottom,
            toolbarTop: tr.top,
            bodyH: br.height,
            headerH: headerH,
            dragY: dragY,
            listScrollH: list.scrollHeight,
            listClientH: list.clientHeight,
            maxScroll: list.scrollHeight - list.clientHeight,
            applied: list.scrollTop,
            rowBottom: rb === null ? null : rb.bottom,
            hitInRow: hit !== null && row !== null && row.contains(hit),
            hitInToolbar: hit !== null && bar.contains(hit)
          };
        })()`,
      )

    // 从「操作」抽屉切回日志抽屉（defaultStop = full），全展开档
    await closeAnySheet()
    await clickToolbar('日志')
    await sleep(350) // 抽屉展开是 CSS 过渡，全展开几何必须在动画结束后取样
    const fullScroll = await readScrollGeo()
    await shoot('BV.o-full')
    assert(
      checks,
      'BV.o 全展开档：body 高 ≈ 面板高 − 把手高（±2），列表可滚且滚到底最后一行底边 <= 面板底边 +1',
      fullScroll !== null &&
        fullScroll.headerH > 0 &&
        Math.abs(fullScroll.bodyH - (fullScroll.panelH - fullScroll.headerH)) <= 2 &&
        fullScroll.maxScroll > 0 &&
        fullScroll.applied > 0 &&
        fullScroll.rowBottom <= fullScroll.panelBottom + 1,
      J(fullScroll),
    )

    // BV.p：拖到第二档（时间轴卡片底边档，≈ 253px）
    const midSnap = await dragSheetDown(cdp, 253)
    const midScroll = await readScrollGeo()
    await shoot('BV.p-mid')
    assert(
      checks,
      'BV.p 中间档：body 高 ≈ 面板高 − dragY − 把手高（±2），列表仍可滚且最后一行底边 <= 可见底边 +1',
      midSnap.dragged === true &&
        midScroll !== null &&
        midScroll.dragY > 100 &&
        midScroll.dragY < 320 &&
        Math.abs(midScroll.bodyH - (midScroll.panelH - midScroll.dragY - midScroll.headerH)) <= 2 &&
        midScroll.listScrollH > midScroll.listClientH &&
        midScroll.applied > 0 &&
        midScroll.rowBottom <= midScroll.slotBottom + 1,
      J({ midSnap, midScroll }),
    )

    // BV.q：再下滑一档到最低档（30vh，≈ 349px）
    const lowSnap = await dragSheetDown(cdp, 96)
    const lowScroll = await readScrollGeo()
    await shoot('BV.q-low')
    assert(
      checks,
      'BV.q 最低档：body 高 > 0，滚到底最后一行底边 <= 可见底边 +1 且行中心可被指针命中',
      lowSnap.dragged === true &&
        lowScroll !== null &&
        lowScroll.dragY > midScroll.dragY + 40 &&
        lowScroll.bodyH > 0 &&
        Math.abs(lowScroll.bodyH - (lowScroll.panelH - lowScroll.dragY - lowScroll.headerH)) <= 2 &&
        lowScroll.rowBottom <= lowScroll.slotBottom + 1 &&
        lowScroll.hitInRow === true &&
        lowScroll.hitInToolbar === false,
      J({ lowSnap, lowScroll }),
    )

    // 收尾：收起抽屉，避免影响后续组
    await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-sheet-collapse]');
        if (btn !== null) btn.click();
        return true;
      })()`,
    )
    await waitFor(`document.querySelector('[data-sheet-panel]') === null`, 2000, '收尾收起抽屉')
  } finally {
    await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
    await sleep(100)
  }
}
