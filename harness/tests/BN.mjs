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
 * - 全页仅一个 `[data-mobile-playbar]`（防 CSS 双份渲染）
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
        // R3b：播放条改由页 0 顶部的 MobilePlaybackBar 承担，不再含音量控件
        var bars = document.querySelectorAll('[data-mobile-playbar]');
        var footers = document.querySelectorAll('footer');
        var inFooter = 0;
        for (var i = 0; i < footers.length; i++) {
          if (footers[i].querySelector('[data-mobile-playbar]')) inFooter++;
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
        var barRect = bars.length ? __lrc._rectOf(bars[0]) : null;
        var lyricRect = lyric ? __lrc._rectOf(lyric) : null;
        return {
          innerWidth: window.innerWidth,
          activityBar: document.querySelector('[title="工作日志"]') !== null,
          footerWithVolume: inFooter,
          barCount: bars.length,
          barTop: barRect ? barRect.top : null,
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
    assert(checks, 'BN.d 播放条单实例（未双份渲染）', narrow.barCount === 1, J(narrow.barCount))
    assert(
      checks,
      'BN.e 播放条位于歌词列表上方',
      narrow.barTop !== null && narrow.lyricTop !== null && narrow.barTop < narrow.lyricTop,
      J({ barTop: narrow.barTop, lyricTop: narrow.lyricTop }),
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

    // R3b：页 0 顶部精简播放条（▶/⏸ + 时间 + 撤销 / 重做），不带滑块与打轴键。
    const playbar = await ev(
      cdp,
      `(function(){
        var page = document.querySelector('[data-mobile-page="lyrics"]');
        var bar = page ? page.querySelector('[data-mobile-playbar]') : null;
        var order = [];
        if (bar !== null) {
          var nodes = bar.querySelectorAll('[data-mobile-play],[data-mobile-time],[data-mobile-undo],[data-mobile-redo]');
          for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            if (el.hasAttribute('data-mobile-play')) order.push('play');
            else if (el.hasAttribute('data-mobile-time')) order.push('time');
            else if (el.hasAttribute('data-mobile-undo')) order.push('undo');
            else order.push('redo');
          }
        }
        var stampButtons = 0;
        if (page !== null) {
          var buttons = page.querySelectorAll('button');
          for (var j = 0; j < buttons.length; j++) {
            if ((buttons[j].textContent || '').trim() === '打轴') stampButtons++;
          }
        }
        // R3b 去卡片框：歌词面板根 / 字级块都不能再带外框与胶囊
        var frame = null;
        var h2s = document.querySelectorAll('h2');
        for (var k = 0; k < h2s.length; k++) {
          if ((h2s[k].textContent || '').trim() !== '歌词块') continue;
          var root = h2s[k].closest('header').parentElement;
          var cs = getComputedStyle(root);
          frame = {
            border: cs.borderTopWidth,
            radius: cs.borderTopLeftRadius,
            bg: cs.backgroundColor
          };
          break;
        }
        var chip = null;
        var chipTime = page ? page.querySelector('[data-line-row] span.ml-1.font-mono') : null;
        if (chipTime !== null && chipTime.parentElement !== null) {
          var pcs = getComputedStyle(chipTime.parentElement);
          chip = { border: pcs.borderTopWidth, radius: pcs.borderTopLeftRadius };
        }
        return {
          exists: bar !== null,
          order: order,
          barHeight: bar !== null ? __lrc._rectOf(bar).height : null,
          playWidth: (function(){ var el = bar ? bar.querySelector('[data-mobile-play]') : null; return el ? __lrc._rectOf(el).width : null; })(),
          undoWidth: (function(){ var el = bar ? bar.querySelector('[data-mobile-undo]') : null; return el ? __lrc._rectOf(el).width : null; })(),
          redoWidth: (function(){ var el = bar ? bar.querySelector('[data-mobile-redo]') : null; return el ? __lrc._rectOf(el).width : null; })(),
          ranges: page ? page.querySelectorAll('input[type="range"]').length : -1,
          stampButtons: stampButtons,
          frame: frame,
          chip: chip
        };
      })()`,
    )
    assert(
      checks,
      'BN.q 页 0 顶部播放条只含 ▶ / 时间 / 撤销 / 重做；播放条 40px、▶ 40、↶↷ 32，列表与字级块均为扁平',
      playbar.exists === true &&
        playbar.order.join(',') === 'play,time,undo,redo' &&
        playbar.barHeight !== null &&
        Math.abs(playbar.barHeight - 40) <= 1 &&
        playbar.playWidth !== null &&
        Math.abs(playbar.playWidth - 40) <= 1 &&
        playbar.undoWidth !== null &&
        Math.abs(playbar.undoWidth - 32) <= 1 &&
        playbar.redoWidth !== null &&
        Math.abs(playbar.redoWidth - 32) <= 1 &&
        playbar.ranges === 0 &&
        playbar.stampButtons === 0 &&
        playbar.frame !== null &&
        playbar.frame.border === '0px' &&
        playbar.frame.radius === '0px' &&
        playbar.chip !== null &&
        playbar.chip.border === '0px' &&
        playbar.chip.radius === '0px',
      J(playbar),
    )

    // R3b：撤销 / 重做闭环。demo 五行都有旧时间，先新建一行拿到真基线 --:--.---
    const prep = await ev(
      cdp,
      `(function(){
        var s = __lrc.store.getState();
        var id = s.appendBlankLine('撤销重做测试');
        s.selectLine(id);
        return { id: id };
      })()`,
    )
    await sleep(150)
    await clickToolbarButton('操作')
    const stampClick = await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-mobile-page="op"] [data-op-action="stamp"]');
        if (btn === null) return { clicked: false };
        btn.click();
        return { clicked: true };
      })()`,
    )
    await sleep(200)
    await clickToolbarButton('歌词')
    await sleep(200)

    const readRowTime = async () =>
      ev(
        cdp,
        `(function(){
          var row = document.querySelector('[data-mobile-page="lyrics"] [data-line-row="${prep.id}"]');
          var time = row ? row.querySelector('span.font-mono') : null;
          return { text: time ? (time.textContent || '').trim() : null };
        })()`,
      )

    const afterStamp = await readRowTime()
    const undoClick = await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-mobile-page="lyrics"] [data-mobile-undo]');
        if (btn === null || btn.disabled) return { clicked: false, disabled: btn !== null && btn.disabled };
        btn.click();
        return { clicked: true, disabled: false };
      })()`,
    )
    await sleep(200)
    const afterUndo = await readRowTime()
    const redoClick = await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-mobile-page="lyrics"] [data-mobile-redo]');
        if (btn === null || btn.disabled) return { clicked: false, disabled: btn !== null && btn.disabled };
        btn.click();
        return { clicked: true, disabled: false };
      })()`,
    )
    await sleep(200)
    const afterRedo = await readRowTime()

    assert(
      checks,
      'BN.r 撤销 / 重做闭环（打轴 00:00.000 → 撤销回 --:--.--- → 重做恢复）',
      stampClick.clicked === true &&
        afterStamp.text === '00:00.000' &&
        undoClick.clicked === true &&
        afterUndo.text === '--:--.---' &&
        redoClick.clicked === true &&
        afterRedo.text === '00:00.000',
      J({
        stampClick,
        afterStamp,
        undoClick,
        afterUndo,
        redoClick,
        afterRedo,
      }),
    )

    // R3c：提词区——固定 80px、三行上下文跟随 activeLineId。
    await clickToolbarButton('操作')
    await sleep(250)
    const focusSecond = await ev(
      cdp,
      `(function(){
        var rows = document.querySelectorAll('[data-mobile-page="lyrics"] [data-line-row]');
        var id = rows.length > 1 ? rows[1].getAttribute('data-line-row') : null;
        if (id !== null) __lrc.store.getState().selectLine(id);
        return { id: id, count: rows.length };
      })()`,
    )
    await sleep(200)
    const prompter = await ev(
      cdp,
      `(function(){
        var page = document.querySelector('[data-mobile-page="op"]');
        var el = page ? page.querySelector('[data-prompter]') : null;
        var rows = el ? el.querySelectorAll('[data-prompter-line]') : [];
        var order = [];
        for (var i = 0; i < rows.length; i++) order.push(rows[i].getAttribute('data-prompter-line'));
        var cur = el ? el.querySelector('[data-prompter-line="current"]') : null;
        var panel = page ? page.querySelector('[data-operation-panel]') : null;
        return {
          exists: el !== null,
          height: el !== null ? __lrc._rectOf(el).height : null,
          order: order,
          currentText: cur ? (cur.textContent || '').trim() : null,
          prompterTop: el !== null ? __lrc._rectOf(el).top : null,
          panelTop: panel !== null ? __lrc._rectOf(panel).top : null
        };
      })()`,
    )
    assert(
      checks,
      'BN.s 操作页顶部提词区 80px，三行顺序 prev/current/next，当前行跟随 activeLineId',
      focusSecond.id !== null &&
        prompter.exists === true &&
        prompter.height !== null &&
        Math.abs(prompter.height - 80) <= 1 &&
        prompter.order.join(',') === 'prev,current,next' &&
        prompter.currentText !== null &&
        prompter.currentText.indexOf('我把名字写在车窗上') >= 0 &&
        prompter.prompterTop !== null &&
        prompter.panelTop !== null &&
        prompter.prompterTop < prompter.panelTop,
      J({ focusSecond, prompter }),
    )

    // R3c：无字级的行不渲染字块；已打轴标志在滚动容器外（行容器第二子节点）。
    const promptNoWords = await ev(
      cdp,
      `(function(){
        var cur = document.querySelector('[data-mobile-page="op"] [data-prompter-line="current"]');
        if (cur === null) return { exists: false };
        var badge = cur.querySelector('[data-prompter-stamped]');
        var scroll = cur.querySelector('[data-prompter-scroll]');
        return {
          exists: true,
          words: cur.querySelectorAll('[data-prompter-word]').length,
          badge: badge !== null,
          badgeIsSecond: badge !== null && cur.children[1] === badge,
          badgeInScroll: badge !== null && badge.closest('[data-prompter-scroll]') !== null,
          scrollX: scroll !== null ? getComputedStyle(scroll).overflowX : null
        };
      })()`,
    )
    assert(
      checks,
      'BN.t 无字级行的当前句不渲染字块；已打轴标志在滚动区外且可横滚',
      promptNoWords.exists === true &&
        promptNoWords.words === 0 &&
        promptNoWords.badge === true &&
        promptNoWords.badgeIsSecond === true &&
        promptNoWords.badgeInScroll === false &&
        promptNoWords.scrollX === 'auto',
      J(promptNoWords),
    )

    // R3c：有字级行按 wordTimestamps 切块；普通点选不高亮，选中字块才高亮。
    const focusFirst = await ev(
      cdp,
      `(function(){
        var rows = document.querySelectorAll('[data-mobile-page="lyrics"] [data-line-row]');
        var id = rows.length > 0 ? rows[0].getAttribute('data-line-row') : null;
        if (id !== null) __lrc.store.getState().selectLine(id);
        return { id: id };
      })()`,
    )
    await sleep(200)
    const readPromptWords = async () =>
      ev(
        cdp,
        `(function(){
          var cur = document.querySelector('[data-mobile-page="op"] [data-prompter-line="current"]');
          if (cur === null) return { exists: false, texts: [], selected: [] };
          var blocks = cur.querySelectorAll('[data-prompter-word]');
          var texts = [];
          var selected = [];
          for (var i = 0; i < blocks.length; i++) {
            texts.push((blocks[i].textContent || '').trim());
            selected.push(blocks[i].getAttribute('data-selected'));
          }
          return { exists: true, texts: texts, selected: selected };
        })()`,
      )
    const plainWords = await readPromptWords()
    const pickSecond = await ev(
      cdp,
      `(function(){
        var id = ${JSON.stringify(focusFirst.id)};
        if (id === null) return { called: false };
        __lrc.store.getState().selectWordAt(id, 1);
        return { called: true };
      })()`,
    )
    await sleep(200)
    const afterPick = await readPromptWords()
    assert(
      checks,
      'BN.u 有字级行的当前句按 wordTimestamps 切块，普通点选无高亮、选中字块高亮',
      focusFirst.id !== null &&
        plainWords.exists === true &&
        plainWords.texts.join('|') === '夜色渐深|风穿过长街' &&
        plainWords.selected.join(',') === '0,0' &&
        pickSecond.called === true &&
        afterPick.selected.join(',') === '0,1',
      J({ focusFirst, plainWords, pickSecond, afterPick }),
    )

    // R4：面板底色统一——面板 / 条 / 页面实心 bg-panel（#1b1e24），
    // 时间轴卡与波形层属于画布，落到 bg-canvas（#14161a）。
    // 375px 下 TimelineStrip 常驻（MobileWorkspace 顶部 data-column-top），
    // 因此一次取满 7 个选择器，无需切桌面视口。
    const surfaces = await ev(
      cdp,
      `(function(){
        function bg(sel){
          var el = document.querySelector(sel);
          return el === null ? null : getComputedStyle(el).backgroundColor;
        }
        return {
          playbar: bg('[data-mobile-playbar]'),
          toolbar: bg('[data-mobile-toolbar]'),
          prompter: bg('[data-prompter]'),
          lyricsPage: bg('[data-mobile-page="lyrics"]'),
          opPage: bg('[data-mobile-page="op"]'),
          timeline: bg('[data-timeline-strip]'),
          waveform: bg('[data-waveform-layer]')
        };
      })()`,
    )
    assert(
      checks,
      'BN.v 面板 / 条 / 页面底色统一为实心 bg-panel（#1b1e24），时间轴与波形层为 bg-canvas（#14161a）',
      surfaces.playbar === 'rgb(27, 30, 36)' &&
        surfaces.toolbar === 'rgb(27, 30, 36)' &&
        surfaces.prompter === 'rgb(27, 30, 36)' &&
        surfaces.lyricsPage === 'rgb(27, 30, 36)' &&
        surfaces.opPage === 'rgb(27, 30, 36)' &&
        surfaces.timeline === 'rgb(20, 22, 26)' &&
        surfaces.waveform === 'rgb(20, 22, 26)',
      J(surfaces),
    )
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
          mobileBars: document.querySelectorAll('[data-mobile-playbar]').length,
          prompters: document.querySelectorAll('[data-prompter]').length,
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
        back.mobileBars === 0 &&
        back.prompters === 0 &&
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
