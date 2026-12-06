// harness/tests/BN.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B4），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { dragSheetDown } from '../lib/gestures.mjs'

/**
 * BN：窄屏结构（375×667）
 *
 * 只断言「结构存在性与相对位置」，不断言任何交互——375px 下播放条控件仍横向
 * 溢出，坐标点击不可靠（控件压缩留给 2c-2）。断言口径：
 * - 活动栏不渲染（`title="工作日志"` 消失）
 * - 布局 `footer` 内不再有播放条（播放条已移入主内容列）
 * - 全页仅一个 `[data-volume-control]`（防 CSS 双份渲染）
 * - 播放条在歌词列表之上（波形下方、列表上方）
 */
export default async function testBN(cdp, checks) {
  const NARROW = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }
  const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }

  // 窄屏不再有 ⋯ 菜单：顶栏与桌面同构，只有三个纯图标 + 二级下拉。
  // 图标没有可见文字，只能按 `data-*` 契约定位。

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
    // 等 matchMedia change → React 重渲染 → ResizeObserver 完成一次 fit
    await sleep(250)

    const narrow = await ev(
      cdp,
      `(function(){
        var vols = document.querySelectorAll('[data-volume-control]');
        var footers = document.querySelectorAll('footer');
        var inFooter = 0;
        for (var i = 0; i < footers.length; i++) {
          if (footers[i].querySelector('[data-volume-control]')) inFooter++;
        }
        var h2s = document.querySelectorAll('h2');
        var lyric = null;
        for (var j = 0; j < h2s.length; j++) {
          if ((h2s[j].textContent || '').trim() === '歌词块') {
            // PanelFrame 根节点是 div，其 header 是直接子节点：header 的父节点即面板根
            lyric = h2s[j].closest('header').parentElement;
            break;
          }
        }
        var volRect = vols.length ? __lrc._rectOf(vols[0]) : null;
        var lyricRect = lyric ? __lrc._rectOf(lyric) : null;
        return {
          innerWidth: window.innerWidth,
          activityBar: document.querySelector('[title="工作日志"]') !== null,
          footerWithVolume: inFooter,
          volCount: vols.length,
          volTop: volRect ? volRect.top : null,
          lyricTop: lyricRect ? lyricRect.top : null
        };
      })()`,
    )

    // 注：375px 下播放条内部控件仍横向溢出（2c-2 才修），移动端模拟会触发
    // shrink-to-fit，`window.innerWidth` 报的是撑开后的 layout viewport（约 738），
    // 因此这里只断言「落在窄屏区间」，不断言精确 375。
    assert(checks, 'BN.a 视口切到窄屏（layout viewport ≤ 767）', narrow.innerWidth <= 767, J(narrow))
    assert(checks, 'BN.b 窄屏不渲染活动栏', narrow.activityBar === false, J(narrow.activityBar))
    assert(checks, 'BN.c 布局页脚内没有播放条', narrow.footerWithVolume === 0, J(narrow.footerWithVolume))
    assert(checks, 'BN.d 播放条单实例（未双份渲染）', narrow.volCount === 1, J(narrow.volCount))
    assert(
      checks,
      'BN.e 播放条位于歌词列表上方',
      narrow.volTop !== null && narrow.lyricTop !== null && narrow.volTop < narrow.lyricTop,
      J({ volTop: narrow.volTop, lyricTop: narrow.lyricTop }),
    )

    // 3b：顶栏折叠的回归锁。桌面控件组改为 display:none 后，375px 不再触发
    // shrink-to-fit（3a 前实测为 738），这里留 5px 容差避免不同 Chromium
    // 版本的亚像素差异导致假红；BN.a 的 `<= 767` 保持原样不动。
    assert(checks, 'BN.g 窄屏 layout viewport 未被内容撑宽（innerWidth ≤ 380）', narrow.innerWidth <= 380, J(narrow.innerWidth))

    // 窄屏顶栏与桌面同构：三个纯图标常在，二级下拉默认不进 DOM。
    const closedMenu = await ev(
      cdp,
      `(function(){
        return {
          importIcon: document.querySelector('[data-topbar-import]') !== null,
          exportIcon: document.querySelector('[data-topbar-export]') !== null,
          settingsIcon: document.querySelector('[data-topbar-settings]') !== null,
          menuItem: document.querySelector('[data-import-audio]') !== null,
          leftTitleVisible: (function(){
            var h = document.querySelector('header h1');
            return h !== null && h.getClientRects().length > 0;
          })(),
          leftTitleText: (function(){
            var h = document.querySelector('header h1');
            return h === null ? null : (h.textContent || '');
          })(),
          // 左侧其余三件（竖线 / 歌名 / 行数）都没有 data-* 契约，按直接子 span
          // 的可见性收集：窄屏应当一个都不渲染出来。
          leftExtrasVisible: (function(){
            var spans = document.querySelectorAll('header > span');
            var shown = [];
            for (var i = 0; i < spans.length; i++) {
              var text = (spans[i].textContent || '').trim();
              if (text === '') continue;
              if (spans[i].getClientRects().length > 0) shown.push(text);
            }
            return shown;
          })()
        };
      })()`,
    )
    assert(
      checks,
      'BN.h 窄屏顶栏保留 Logo（含「LRC」）、隐藏歌名 / 行数 / 竖线，且三个图标常在',
      closedMenu.importIcon === true &&
        closedMenu.exportIcon === true &&
        closedMenu.settingsIcon === true &&
        closedMenu.leftTitleVisible === true &&
        typeof closedMenu.leftTitleText === 'string' &&
        closedMenu.leftTitleText.indexOf('LRC') >= 0 &&
        closedMenu.leftExtrasVisible.length === 0,
      J(closedMenu),
    )
    assert(
      checks,
      'BN.h.2 窄屏下拉条目默认不在 DOM',
      closedMenu.menuItem === false,
      J(closedMenu.menuItem),
    )

    // 点「导入」图标 → 断言三个条目可见 → 再点图标收起 → 断言条目消失。
    const clickImport = await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-topbar-import]');
        if (btn === null) return { clicked: false };
        btn.click();
        return { clicked: true };
      })()`,
    )
    await sleep(150)
    const openedEntries = await ev(
      cdp,
      `(function(){
        var keys = ['audio', 'text', 'manual'];
        var visible = [];
        for (var i = 0; i < keys.length; i++) {
          var el = document.querySelector('[data-import-' + keys[i] + ']');
          if (el !== null && el.getClientRects().length > 0) visible.push(keys[i]);
        }
        return { visible: visible };
      })()`,
    )
    assert(
      checks,
      'BN.i 点「导入」图标后下拉展开（三个条目可见）',
      clickImport.clicked === true && openedEntries.visible.length === 3,
      J({ clickImport, openedEntries }),
    )

    await ev(
      cdp,
      `(function(){var b=document.querySelector('[data-topbar-import]');if(b!==null)b.click();return true})()`,
    )
    await sleep(150)
    const collapsedEntries = await ev(
      cdp,
      `(function(){return {exists: document.querySelector('[data-import-audio]') !== null}})()`,
    )
    assert(
      checks,
      'BN.j 再点「导入」图标后下拉收起（条目不再进 DOM）',
      collapsedEntries.exists === false,
      J(collapsedEntries),
    )

    // 2d-1a：移动端底部工具栏骨架（流内 flex 子项，非 fixed）。
    // 用 data-mobile-toolbar 定位，避免与 ActivityBar 的 title 探针互相牵扯。
    const narrowToolbar = await ev(
      cdp,
      `(function(){
        var bar = document.querySelector('[data-mobile-toolbar]');
        var r = bar ? __lrc._rectOf(bar) : null;
        return {
          exists: bar !== null,
          visible: bar !== null && bar.getClientRects().length > 0,
          buttons: bar ? bar.querySelectorAll('button').length : 0,
          bottom: r ? r.bottom : null,
          innerHeight: window.innerHeight
        };
      })()`,
    )
    assert(
      checks,
      'BN.k 窄屏渲染底部工具栏且三个按钮可见',
      narrowToolbar.visible === true && narrowToolbar.buttons === 3,
      J(narrowToolbar),
    )
    // 根节点 p-1（4px）把底栏从视口底缘托起，故留 5px 容差
    assert(
      checks,
      'BN.m 底部工具栏贴近视口底缘（含根节点 4px 留白）',
      narrowToolbar.bottom !== null && Math.abs(narrowToolbar.innerHeight - narrowToolbar.bottom) <= 5,
      J(narrowToolbar),
    )

    // R3a：下半部为双页 pager，初始停页 0（歌词）。
    const initialPages = await ev(
      cdp,
      `(function(){
        var lyrics = document.querySelector('[data-mobile-page="lyrics"]');
        var op = document.querySelector('[data-mobile-page="op"]');
        return {
          lyrics: lyrics === null ? null : lyrics.getAttribute('aria-hidden'),
          op: op === null ? null : op.getAttribute('aria-hidden')
        };
      })()`,
    )
    assert(
      checks,
      'BN.p 初始停在页 0（歌词页 aria-hidden=false，操作页 aria-hidden=true）',
      initialPages.lyrics === 'false' && initialPages.op === 'true',
      J(initialPages),
    )

    // 占位反馈：点击后由全局 ToastHost 渲染 role=status，文案在卡片内。
    const clickToolbarButton = async (title) => {
      const clicked = await ev(
        cdp,
        `(function(){
          var btn = document.querySelector('[data-mobile-toolbar] button[title="${title}"]');
          if (btn === null) return { clicked: false };
          btn.click();
          return { clicked: true };
        })()`,
      )
      await sleep(150)
      const toast = await ev(
        cdp,
        `(function(){
          var el = document.querySelector('[role="status"]');
          return { text: el ? (el.textContent || '').trim() : null };
        })()`,
      )
      return { clicked, toast }
    }

    const logFeedback = await clickToolbarButton('日志')
    const logSheet = await ev(
      cdp,
      `(function(){
        return {
          panel: document.querySelector('[data-sheet-panel]') !== null,
          backdrop: document.querySelector('[data-sheet-backdrop]') !== null
        };
      })()`,
    )
    assert(
      checks,
      'BN.n 点「日志」打开底部抽屉（面板出现、无遮罩）',
      logFeedback.clicked.clicked === true &&
        logSheet.panel === true &&
        logSheet.backdrop === false,
      J({ clicked: logFeedback.clicked, logSheet }),
    )
    // 关掉抽屉，避免面板干扰后续「操作」按钮的断言；无遮罩后只能拖把手关闭
    await dragSheetDown(cdp, 500)

    const actionFeedback = await clickToolbarButton('操作')
    const opPage = await ev(
      cdp,
      `(function(){
        var op = document.querySelector('[data-mobile-page="op"]');
        return {
          sheet: document.querySelector('[data-sheet-panel]') !== null,
          backdrop: document.querySelector('[data-sheet-backdrop]') !== null,
          opAria: op === null ? null : op.getAttribute('aria-hidden'),
          opPanel: document.querySelector('[data-operation-panel]') !== null
        };
      })()`,
    )
    assert(
      checks,
      'BN.o 点「操作」切到操作页（无抽屉、页 1 aria-hidden=false、操作面板常驻）',
      actionFeedback.clicked.clicked === true &&
        opPage.sheet === false &&
        opPage.backdrop === false &&
        opPage.opAria === 'false' &&
        opPage.opPanel === true,
      J({ clicked: actionFeedback.clicked, opPage }),
    )
    // 切回页 0，避免切页状态影响 finally 的桌面断言
    await clickToolbarButton('歌词')
    await sleep(200)
  } finally {
    // 断言失败 / 抛错也必须还原桌面视口，否则后续组全部跑在手机视口里
    await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
    await sleep(100)
    const back = await ev(
      cdp,
      `(function(){
        var vols = document.querySelectorAll('[data-volume-control]');
        var footers = document.querySelectorAll('footer');
        var bar = null;
        for (var i = 0; i < footers.length; i++) {
          if (footers[i].querySelector('[data-volume-control]')) { bar = footers[i]; break; }
        }
        // 量页脚容器而不是音量控件本身：音量 label 在 56px 高条内垂直居中，
        // 其 bottom 天然离视口底还有一截，不能代表播放条位置
        var r = bar ? __lrc._rectOf(bar) : null;
        return {
          count: vols.length,
          hasFooterBar: bar !== null,
          bottom: r ? r.bottom : null,
          innerHeight: window.innerHeight
        };
      })()`,
    )
    assert(
      checks,
      'BN.f 恢复桌面视口后播放条回到页面底部',
      back.count === 1 &&
        back.hasFooterBar === true &&
        back.bottom !== null &&
        Math.abs(back.innerHeight - back.bottom) <= 20,
      J(back),
    )

    // 2d-1a：桌面端条件渲染不产生不可见 DOM（isNarrow 闸门，而非纯 CSS 隐藏）
    const desktopToolbar = await ev(
      cdp,
      `(function(){
        var bar = document.querySelector('[data-mobile-toolbar]');
        return {
          exists: bar !== null,
          visible: bar !== null && bar.getClientRects().length > 0
        };
      })()`,
    )
    assert(
      checks,
      'BN.l 恢复桌面视口后不渲染底部工具栏',
      desktopToolbar.exists === false || desktopToolbar.visible === false,
      J(desktopToolbar),
    )
  }
}
