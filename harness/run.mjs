// LRC-Editor 多选拖动：A~M（第一批/第二批拖动回归）+ N~S（选择层去类型化 / 入口拒绝 / 多选删除）+ T（单行删除同步集合）
// + AL~AW（视口跟随平滑动画 / 屏外播放头箭头 / 三项设置）
// 运行: node run.mjs   （可传测试 id，如 `node run.mjs N O`）
import process from 'node:process'

import {
  APP, J, MOD, PORT, connect, eq, ev, sleep,
} from './lib/cdp.mjs'
import {
  assert, chipLeftExpr, clickBlock, deleteRow, dragBlock, dragBlockEdge,
  keyPress, mouse, pressTab, readState, reset, waitReady, wordInnerTransformExpr,
} from './lib/app.mjs'
import {
  WAV_PATH, advanceTo, armPlayback, ensureSilenceWav, importAudio, setupAudio, waitAudioReady,
} from './lib/audio.mjs'
import {
  distinctValues, dragSheetDown, dragSplitter, moveTo, pickBlockPoint, pressAt,
  releaseAt, setView, stripPoint, touch, touchEnd, touchMove, touchStart,
  viewGeom, viewStart, wheelAt,
} from './lib/gestures.mjs'
import {
  SETTINGS_ALL_ITEM_IDS, SNAP_GRID_ONLY, SNAP_LINE_ONLY, SNAP_OFF_GRID_ON, closeTo,
  confirmTexts, ensureSettings, exportRows, fmt3, openLineSheet, setPrimaryText,
  setSettingsControl, setupSnapCase, setupSnapDefault, stripTags, timecodeMs, volumePoint,
} from './tests/_shared.mjs'
import testA from './tests/A.mjs'
import testB from './tests/B.mjs'
import testC from './tests/C.mjs'
import testD from './tests/D.mjs'
import testE from './tests/E.mjs'
import testF from './tests/F.mjs'
import testG from './tests/G.mjs'
import testH from './tests/H.mjs'
import testI from './tests/I.mjs'
import testJ from './tests/J.mjs'
import testK from './tests/K.mjs'
import testL from './tests/L.mjs'
import testM from './tests/M.mjs'
import testN from './tests/N.mjs'
import testO from './tests/O.mjs'
import testP from './tests/P.mjs'
import testQ from './tests/Q.mjs'
import testR from './tests/R.mjs'
import testS from './tests/S.mjs'
import testT from './tests/T.mjs'
import testU from './tests/U.mjs'
import testV from './tests/V.mjs'
import testW from './tests/W.mjs'
import testX from './tests/X.mjs'
import testY from './tests/Y.mjs'
import testZ from './tests/Z.mjs'
import testAA from './tests/AA.mjs'
import testAB from './tests/AB.mjs'
import testAC from './tests/AC.mjs'
import testAD from './tests/AD.mjs'
import testAE from './tests/AE.mjs'
import testAF from './tests/AF.mjs'
import testAG from './tests/AG.mjs'
import testAH from './tests/AH.mjs'
import testAI from './tests/AI.mjs'
import testAJ from './tests/AJ.mjs'
import testAK from './tests/AK.mjs'
import testPRE from './tests/PRE.mjs'
import testAL from './tests/AL.mjs'
import testAM from './tests/AM.mjs'
import testAN from './tests/AN.mjs'
import testAO from './tests/AO.mjs'
import testAP from './tests/AP.mjs'
import testAQ from './tests/AQ.mjs'
import testAR from './tests/AR.mjs'
import testAS from './tests/AS.mjs'
import testAT from './tests/AT.mjs'
import testAU from './tests/AU.mjs'
import testAV from './tests/AV.mjs'
import testAW from './tests/AW.mjs'
import testAX from './tests/AX.mjs'
import testAY from './tests/AY.mjs'
import testAZ from './tests/AZ.mjs'
import testBA from './tests/BA.mjs'
import testBB from './tests/BB.mjs'
import testBC from './tests/BC.mjs'
import testBD from './tests/BD.mjs'
import testBE from './tests/BE.mjs'
import testBF from './tests/BF.mjs'
import testBG from './tests/BG.mjs'
import testBH from './tests/BH.mjs'
import testBI from './tests/BI.mjs'
import testBJ from './tests/BJ.mjs'
import testBK from './tests/BK.mjs'
import testBL from './tests/BL.mjs'
import testBM from './tests/BM.mjs'
import testBN from './tests/BN.mjs'
import testBO from './tests/BO.mjs'
import testBP from './tests/BP.mjs'
import testBQ from './tests/BQ.mjs'
import testBR from './tests/BR.mjs'
import testBS from './tests/BS.mjs'
import testBT from './tests/BT.mjs'
import testBU from './tests/BU.mjs'
import testBV from './tests/BV.mjs'
import testBW from './tests/BW.mjs'
import testCA from './tests/CA.mjs'
import testBX from './tests/BX.mjs'
import testBY from './tests/BY.mjs'
import testBZ from './tests/BZ.mjs'
import testSA from './tests/SA.mjs'
import testSB from './tests/SB.mjs'

/* ------------------------------ bootstrap ----------------------------- */
const BOOTSTRAP = `
(() => {
  if (window.__bootStarted) return;
  window.__bootStarted = true;
  window.__bootReady = false;
  window.__bootError = null;
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  (async function () {
    var findUrl = function (needle) {
      var es = performance.getEntriesByType('resource');
      for (var i = 0; i < es.length; i++) {
        if (es[i].name.indexOf(needle) >= 0) return es[i].name;
      }
      return null;
    };
    var find = async function (needle) {
      var url = null;
      for (var i = 0; i < 400 && !url; i++) { url = findUrl(needle); if (!url) await sleep(20); }
      return url;
    };
    var url = await find('/stores/editorStore.ts');
    if (!url) throw new Error('editorStore module url not found');
    var mod = await import(url);
    var store = mod.useEditorStore;
    var selectVisibleLines = mod.selectVisibleLines;
    // 导出组装必须与 App 共用同一个具名函数，禁止在此自拼 serializeLrc
    var buildExportText = mod.buildExportText;
    // 字级清空场景：store 无「单字清空」入口，只能按回放层语义注入 absolute（null = 删键）
    var appendOperation = null;
    var _undoEntries = null;
    var _replayMod = null;
    var logUrl = await find('/operations/log.ts');
    if (logUrl) { try { var logMod = await import(logUrl); appendOperation = logMod.appendOperation; _undoEntries = logMod.undoEntries; } catch (e) {} }
    var replayUrl = await find('/operations/replay.ts');
    if (replayUrl) { try { _replayMod = await import(replayUrl); } catch (e) {} }
    var settingsUrl = await find('/stores/settingsStore.ts');
    if (!settingsUrl) throw new Error('settingsStore module url not found');
    var settingsMod = await import(settingsUrl);
    var settingsStore = settingsMod.useSettingsStore;
    var toastUrl = await find('/stores/toastStore.ts');
    if (!toastUrl) throw new Error('toastStore module url not found');
    var toastMod = await import(toastUrl);
    var toastStore = toastMod.useToastStore;
    // 跟随目标比例：从应用常量取，避免在 harness 里硬编码 0.2 造成口径漂移
    var _ftr = 0.2;
    var constUrl = await find('/timeline/constants.ts');
    if (constUrl) {
      try {
        var constMod = await import(constUrl);
        if (typeof constMod.FOLLOW_TARGET_RATIO === 'number') _ftr = constMod.FOLLOW_TARGET_RATIO;
      } catch (e) { /* 用默认值兜底 */ }
    }
    // 按视口取跟随比例（窄屏 0.15 / 0.85，桌面 0.2 / 0.8）：直接测应用纯函数，禁止在 harness 里复刻分支
    var _followRatiosFor = null;
    var followRatiosUrl = await find('/timeline/followRatios.ts');
    if (followRatiosUrl) {
      try {
        var followMod = await import(followRatiosUrl);
        if (typeof followMod.followRatiosFor === 'function') _followRatiosFor = followMod.followRatiosFor;
      } catch (e) { /* 用默认值兜底 */ }
    }
    // 网格吸附：档位换算与刻度尺共用 adaptiveGridMs + LABEL_MIN_GAP_PX，禁止在 harness 里硬编码
    var _adaptiveGridMs = null;
    var _labelMinGapPx = null;
    // 未打轴块占位间隔：从应用常量取，避免在 harness 里硬编码 1000
    var _defaultBlockMs = 1000;
    if (constUrl) {
      try {
        var constMod2 = await import(constUrl);
        if (typeof constMod2.LABEL_MIN_GAP_PX === 'number') _labelMinGapPx = constMod2.LABEL_MIN_GAP_PX;
        if (typeof constMod2.DEFAULT_BLOCK_MS === 'number') _defaultBlockMs = constMod2.DEFAULT_BLOCK_MS;
      } catch (e) { /* 用默认值兜底 */ }
    }
    // 字级虚拟时间间隔：从切分歌词的常量取，避免在 harness 里硬编码 200
    var _wordCutGapMs = 200;
    var wordTimesUrl = await find('/lyrics/wordTimes.ts');
    if (wordTimesUrl) {
      try {
        var wordTimesMod = await import(wordTimesUrl);
        if (typeof wordTimesMod.WORD_CUT_DEFAULT_GAP_MS === 'number') {
          _wordCutGapMs = wordTimesMod.WORD_CUT_DEFAULT_GAP_MS;
        }
      } catch (e) { /* 用默认值兜底 */ }
    }
    var timeMapUrl = await find('/timeline/timeMap.ts');
    if (timeMapUrl) {
      try {
        var timeMapMod = await import(timeMapUrl);
        if (typeof timeMapMod.adaptiveGridMs === 'function') _adaptiveGridMs = timeMapMod.adaptiveGridMs;
      } catch (e) { /* 用默认值兜底 */ }
    }
    // ---- 视口观测：fiber 扫描拿 kernel / adapters（含函数，不能经 ev 返回） ----
    var _kernel = null;
    var _adapters = null;
    var _isKernel = function (v) {
      return v && typeof v.getSnapshot === 'function' && typeof v.followPlayhead === 'function' && typeof v.subscribeFrame === 'function';
    };
    var _isAdapters = function (v) {
      return v && v.audio && typeof v.audio.getCurrentTimeMs === 'function' && typeof v.audio.seek === 'function';
    };
    var _rootFiber = function () {
      var root = document.getElementById('root');
      if (!root) return null;
      var keys = Object.keys(root);
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf('__reactContainer$') === 0) return root[keys[i]];
      }
      return null;
    };
    var _scanFiber = function (fiber) {
      if (!fiber) return 0;
      var stack = [fiber];
      var guard = 0;
      while (stack.length && guard < 40000) {
        guard++;
        var f = stack.pop();
        var props = f.memoizedProps;
        if (props && props.value) {
          // TimelineViewportContext 的 value 是 { kernel, durationMs }，kernel 在 .kernel 上
          if (!_kernel) {
            if (_isKernel(props.value)) _kernel = props.value;
            else if (_isKernel(props.value.kernel)) _kernel = props.value.kernel;
          }
          if (!_adapters && _isAdapters(props.value)) _adapters = props.value;
        }
        if (f.child) stack.push(f.child);
        if (f.sibling) stack.push(f.sibling);
      }
      return guard;
    };
    var _ensureAll = function () {
      if (_kernel && _adapters) return true;
      var start = _rootFiber();
      if (start) _scanFiber(start);
      return !!(_kernel && _adapters);
    };
    // ---- viewStartMs 镜像（snapshot 不含此值，只能从 frame 广播观测） ----
    var _last = { startMs: 0, seq: 0 };
    var _unsubMirror = null;
    var _mrStart = null;
    var _mrSamples = [];
    var _startMirror = function () {
      if (!_ensureAll()) return false;
      if (!_unsubMirror) {
        _unsubMirror = _kernel.subscribeFrame(function (frame) {
          _last.startMs = frame.view.startMs;
          _last.seq++;
          if (_mrStart !== null) {
            _mrSamples.push({ t: Date.now(), s: frame.view.startMs, p: frame.view.pixelsPerMs });
            if (_mrSamples.length > 8000) _mrSamples.shift();
          }
        });
      }
      return true;
    };
    var api = {
      store: store,
      state: function () { return store.getState(); },
      ids: function () { return store.getState().document.lines.map(function (l) { return l.id; }); },
      texts: function () { return store.getState().document.lines.map(function (l) { return l.text; }); },
      times: function (id) { return (store.getState().replay.lineTimestamps[id] || []).slice(); },
      logLen: function () { return store.getState().log.entries.length; },
      last: function () { var e = store.getState().log.entries; return e.length ? e[e.length - 1] : null; },
      sel: function () {
        var s = store.getState().selection;
        return { lineIds: s.lineIds.slice(), activeLineId: s.activeLineId, anchorLineId: s.anchorLineId };
      },
      visibleIds: function () {
        return selectVisibleLines(store.getState().document, store.getState().replay).map(function (l) { return l.id; });
      },
      // 导出文本：与 App.handleExportLrc 共用 buildExportText（不做任何自拼）
      buildExport: function (ms) {
        return buildExportText(store.getState().document, store.getState().replay, ms);
      },
      settings: function () { return settingsStore.getState().settings; },
      settingsStore: settingsStore,
      updateSettings: function (patch) {
        settingsStore.getState().update(patch);
        return settingsStore.getState().settings;
      },
      storedSettingsRaw: function () { return localStorage.getItem('lrc-editor:lrc-editor/settings'); },
      block: function (id) { return document.querySelector('[data-lyric-block][data-line-id="' + id + '"]'); },
      rect: function (id) {
        var el = api.block(id); if (!el) return null;
        var r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      },
      style: function (id) {
        var el = api.block(id); if (!el) return null;
        return { transform: el.style.transform, zIndex: el.style.zIndex, cursor: el.style.cursor };
      },
      ppms: function () {
        var ids = api.ids();
        var a = api.rect(ids[0]); var b = api.rect(ids[3]);
        var ta = api.times(ids[0])[0]; var tb = api.times(ids[3])[0];
        if (!a || !b || ta === undefined || tb === undefined) return null;
        return (b.left - a.left) / (tb - ta);
      },
      point: function (id, dx) {
        var r = api.rect(id); if (!r) return null;
        return { x: r.left + 10 + (dx || 0), y: r.top + r.height / 2 };
      },
      elementAt: function (x, y) {
        var el = document.elementFromPoint(x, y); if (!el) return null;
        var b = el.closest('[data-lyric-block]');
        return b ? (b.getAttribute('data-line-id') || 'block') : (el.tagName || 'unknown');
      },
      addBlank: function (t) { return store.getState().appendBlankLine(t); },
      clearSel: function () { store.getState().clearLineSelection(); },
      blur: function () { var a = document.activeElement; if (a && a.blur) a.blur(); return document.activeElement ? document.activeElement.tagName : 'none'; },
      activeTag: function () { return document.activeElement ? document.activeElement.tagName : 'none'; },
      // BH：Tab 焦点循环探针（选择器与 useDialogFocusTrap 保持一致）
      _sigOf: function (el) {
        if (!el) return 'none';
        var mark = '';
        var keys = ['data-confirm-ok', 'data-confirm-cancel', 'data-confirm-dont-ask', 'data-primary-text', 'data-line-time-input', 'data-word-input'];
        for (var i = 0; i < keys.length; i++) {
          if (el.hasAttribute && el.hasAttribute(keys[i])) { mark = keys[i]; break; }
        }
        return el.tagName.toLowerCase() + '|' + (el.getAttribute('aria-label') || '') + '|' + mark +
          '|' + (el.textContent || '').trim().slice(0, 20);
      },
      _topDialog: function () {
        var list = document.querySelectorAll('[role="dialog"]');
        var dlg = null;
        for (var i = 0; i < list.length; i++) { if (list[i].getClientRects().length > 0) dlg = list[i]; }
        return dlg;
      },
      _dialogFocusables: function (dlg) {
        if (!dlg) return [];
        var sel = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), ' +
          'select:not([disabled]), a[href], [contenteditable]:not([contenteditable="false"]), ' +
          '[tabindex]:not([tabindex="-1"])';
        var all = dlg.querySelectorAll(sel);
        var out = [];
        for (var i = 0; i < all.length; i++) { if (all[i].getClientRects().length > 0) out.push(all[i]); }
        return out;
      },
      topDialogFocusableCount: function () { return api._dialogFocusables(api._topDialog()).length; },
      activeInfo: function () {
        var el = document.activeElement;
        var dlg = el && el.closest ? el.closest('[role="dialog"]') : null;
        var confirm = el && el.closest ? el.closest('[data-confirm-dialog]') : null;
        return {
          sig: api._sigOf(el),
          tag: el ? el.tagName.toLowerCase() : 'none',
          inside: !!dlg,
          dialogLabel: dlg ? (dlg.getAttribute('aria-label') || dlg.getAttribute('aria-labelledby') || '') : '',
          inConfirm: !!confirm,
        };
      },
      activeSignature: function () { return api._sigOf(document.activeElement); },
      dialogEdgeSignatures: function () {
        var list = api._dialogFocusables(api._topDialog());
        if (list.length === 0) return { first: null, last: null, count: 0 };
        return {
          first: api._sigOf(list[0]),
          last: api._sigOf(list[list.length - 1]),
          count: list.length,
        };
      },
      focusDialogEdge: function (edge) {
        var list = api._dialogFocusables(api._topDialog());
        if (list.length === 0) return null;
        var el = edge === 'last' ? list[list.length - 1] : list[0];
        el.focus();
        return api._sigOf(el);
      },
      clickButtonText: function (label) {
        var btns = document.querySelectorAll('button');
        for (var i = 0; i < btns.length; i++) {
          if ((btns[i].textContent || '').trim() === label) { btns[i].click(); return true; }
        }
        return false;
      },
      clickTopDialogButton: function (label) {
        var dlg = api._topDialog();
        if (!dlg) return false;
        var btns = dlg.querySelectorAll('button');
        for (var i = 0; i < btns.length; i++) {
          if ((btns[i].textContent || '').trim() === label) { btns[i].click(); return true; }
        }
        return false;
      },
      // R 条：真实 ⋮ 弹窗路径 —— 点击第 index 个面板「行操作」按钮打开 LineActionSheet
      openSheet: function (index) {
        var btns = document.querySelectorAll('button[aria-label="行操作"]');
        var i = index == null ? 0 : index;
        if (!btns[i]) return -1;
        btns[i].click();
        return btns.length;
      },
      dialogOpen: function () { return document.querySelector('[role="dialog"]') !== null; },
      // 弹窗里新增了「行级时间戳」输入框（置顶），不能再靠"第一个 text 输入"定位主文本
      focusDialogField: function () {
        var el = document.querySelector('[role="dialog"] [data-primary-text]');
        if (!el) return false;
        el.focus();
        return document.activeElement === el;
      },
      // React 受控输入：必须用原生 setter + 派发 input 事件，直接改 .value 不会触发 onChange
      _setNativeValue: function (el, value) {
        var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        var setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        setter.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return el.value;
      },
      lineTimeInputEl: function () { return document.querySelector('[role="dialog"] [data-line-time-input]'); },
      lineTimeInputValue: function () { var el = api.lineTimeInputEl(); return el ? el.value : null; },
      setLineTimeInput: function (value) {
        var el = api.lineTimeInputEl(); if (!el) return false;
        api._setNativeValue(el, value);
        return el.value;
      },
      lineTimeInvalid: function () {
        var el = api.lineTimeInputEl(); return el ? el.getAttribute('aria-invalid') === 'true' : null;
      },
      wordInputs: function () { return document.querySelectorAll('[role="dialog"] [data-word-input]'); },
      wordInputCount: function () { return api.wordInputs().length; },
      wordInputValue: function (index) { var el = api.wordInputs()[index]; return el ? el.value : null; },
      setWordInput: function (index, value) {
        var el = api.wordInputs()[index]; if (!el) return false;
        api._setNativeValue(el, value);
        return el.value;
      },
      _dialogBtn: function (label) {
        var btns = document.querySelectorAll('[role="dialog"] button');
        for (var i = 0; i < btns.length; i++) {
          if ((btns[i].textContent || '').trim() === label) return btns[i];
        }
        return null;
      },
      dialogSaveDisabled: function () { var b = api._dialogBtn('保存'); return b ? b.disabled === true : null; },
      clickDialogSave: function () { var b = api._dialogBtn('保存'); if (!b) return false; b.click(); return true; },
      // 保存前确认弹窗：面板存在 / 确认 / 取消
      confirmOpen: function () { return document.querySelector('[data-confirm-dialog]') !== null; },
      clickConfirmOk: function () {
        var b = document.querySelector('[data-confirm-ok]'); if (!b) return false; b.click(); return true;
      },
      clickConfirmCancel: function () {
        var b = document.querySelector('[data-confirm-cancel]'); if (!b) return false; b.click(); return true;
      },
      // 弹窗内「以后用 toast 提示」勾选框
      confirmDontAskChecked: function () { return !!document.querySelector('[data-confirm-dont-ask]:checked'); },
      clickConfirmDontAsk: function () {
        var el = document.querySelector('[data-confirm-dont-ask]'); if (!el) return false; el.click(); return true;
      },
      // 正文输入框的当前 DOM 值：验证「取消后不写入」时框架把值回写成 drafts.text
      primaryTextValue: function () {
        var el = document.querySelector('[role="dialog"] [data-primary-text]');
        return el ? el.value : null;
      },
      // 切分字块：入口按钮 → 二级弹窗 → 点第一道竖缝 → 确定（只写草案，不落 store）
      clickCutEntry: function () { var b = api._dialogBtn('切分字块'); if (!b) return false; b.click(); return true; },
      cutDialogOpen: function () {
        return document.querySelector('[role="dialog"][aria-label="切分字块"]') !== null;
      },
      clickFirstSeam: function () {
        var b = document.querySelector('[role="dialog"][aria-label="切分字块"] button[aria-label^="在第"]');
        if (!b) return false; b.click(); return true;
      },
      clickCutOk: function () {
        var dlg = document.querySelector('[role="dialog"][aria-label="切分字块"]');
        if (!dlg) return false;
        var btns = dlg.querySelectorAll('button');
        for (var i = 0; i < btns.length; i++) {
          if ((btns[i].textContent || '').trim() === '确定') { btns[i].click(); return true; }
        }
        return false;
      },
      cutDraftRows: function () {
        return document.querySelectorAll('[role="dialog"] input[aria-label^="切分块"]').length;
      },
      wordTimes: function (id) {
        var st = store.getState();
        var line = st.document.lines.find(function (l) { return l.id === id; });
        if (!line) return null;
        return line.wordTimestamps.map(function (_, i) {
          var v = st.replay.wordTimestamps[id + '#' + i];
          return v === undefined ? null : v;
        });
      },
      // BI：字级游标（文本流游标）读数
      wordCursor: function () { return store.getState().wordCursor; },
      // BI：按「字下标」找渲染出来的字卡（chip 可能合并多个字，命中任一即返回）
      chipRect: function (lineId, wordIndex) {
        var b = api.block(lineId);
        if (!b) return null;
        var chips = b.querySelectorAll('[data-word-chip]');
        for (var i = 0; i < chips.length; i++) {
          var raw = chips[i].getAttribute('data-chip-indices') || '';
          var idx = raw === '' ? [] : raw.split(',').map(Number);
          if (idx.indexOf(wordIndex) >= 0) {
            var r = chips[i].getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, width: r.width };
          }
        }
        return null;
      },
      // CA：按 DOM 顺序读取块内全部字卡（虚拟标记 / 排布时间 / 左缘），断言虚拟时间只进渲染
      chipVirtualTimes: function (lineId) {
        var b = api.block(lineId);
        if (!b) return null;
        var chips = b.querySelectorAll('[data-word-chip]');
        var out = [];
        for (var i = 0; i < chips.length; i++) {
          var el = chips[i];
          var raw = el.getAttribute('data-chip-indices') || '';
          var vt = el.getAttribute('data-chip-virtual-time');
          var r = el.getBoundingClientRect();
          out.push({
            indices: raw === '' ? [] : raw.split(',').map(Number),
            virtual: el.getAttribute('data-chip-virtual') === 'true',
            virtualTime: vt === null ? null : Number(vt),
            timeMs: el.getAttribute('data-chip-time-ms'),
            left: r.left,
          });
        }
        return out;
      },
      // 字级清空场景：store 无「单字清空」入口（setWordTimestamps 过滤非有限值），
      // 只能按回放层语义注入 absolute（timeMs=null → 删键），并自行重建 replay。
      absWord: function (lineId, wordIndex, timeMs) {
        var st = store.getState();
        if (!appendOperation || !_replayMod) return { ok: false, reason: 'modules-missing' };
        var line = st.document.lines.find(function (l) { return l.id === lineId; });
        if (!line) return { ok: false, reason: 'no-line' };
        var wordRefs = line.wordTimestamps.map(function (_, i) { return { lineId: lineId, wordIndex: i }; });
        var next = appendOperation(st.log, {
          kind: 'word-timestamp',
          scope: { lineIds: [lineId], wordRefs: wordRefs, timeRange: null },
          delta: { mode: 'absolute', values: [{ lineId: lineId, wordIndex: wordIndex, timeMs: timeMs }] },
          description: (timeMs === null ? '清空字级时间戳' : '设置字级时间戳') + '（harness）',
          baseVersion: st.document.version,
        });
        var replay = _replayMod.replayOperations(next, _replayMod.buildBaselineFromDocument(st.document));
        store.setState({ log: next, replay: replay });
        return { ok: true, logLen: next.entries.length };
      },
      // 「撤销行级时间」：链头无行级的唯一自产路径（clear-timestamps 会进 clearedLineLines，
      // 走不到 buildExportText 的继承链），故此处用 undo 目标行级打轴记录来复现。
      undoLineStamp: function (lineId) {
        var st = store.getState();
        if (!_undoEntries || !_replayMod) return { ok: false, reason: 'modules-missing' };
        var entry = null;
        for (var i = 0; i < st.log.entries.length; i++) {
          var e = st.log.entries[i];
          if (e.kind === 'manual-timestamp' && e.status === 'active' && e.delta && e.delta.mode === 'absolute'
            && e.scope && e.scope.lineIds.length === 1 && e.scope.lineIds[0] === lineId) { entry = e; break; }
        }
        if (!entry) return { ok: false, reason: 'no-entry' };
        var next = _undoEntries(st.log, [entry.id]);
        var replay = _replayMod.replayOperations(next, _replayMod.buildBaselineFromDocument(st.document));
        store.setState({ log: next, replay: replay });
        return { ok: true, entryId: entry.id };
      },
      // 日志条目：li[data-entry-id] 内第一个 button 是展开/收起开关
      expandLogEntry: function (entryId) {
        var li = document.querySelector('[data-entry-id="' + entryId + '"]');
        if (!li) return false;
        var b = li.querySelector('button');
        if (!b) return false;
        b.click();
        return true;
      },
      logEntryText: function (entryId) {
        var li = document.querySelector('[data-entry-id="' + entryId + '"]');
        return li ? li.textContent : null;
      },
      closeDialog: function () {
        var b = document.querySelector('[role="dialog"] button[aria-label="关闭"]');
        if (!b) return false;
        b.click();
        return true;
      },
      // R 条：注入聚焦 textarea（无弹窗）作隔离验证
      injectProbe: function () {
        var el = document.createElement('textarea');
        el.id = '__probe_input';
        document.body.appendChild(el);
        el.focus();
        return document.activeElement === el;
      },
      dropProbe: function () {
        var el = document.getElementById('__probe_input');
        if (el && el.parentNode) el.parentNode.removeChild(el);
        var a = document.activeElement;
        if (a && a.blur) a.blur();
        return true;
      },
      // T 条：单行删除按钮定位 —— 行内「删除」按钮仅在面板不窄时渲染；收窄时只存在于 ⋮ 弹窗
      rowDeleteCount: function () { return document.querySelectorAll('button[aria-label="删除"]').length; },
      clickInlineDelete: function (index) {
        var btns = document.querySelectorAll('button[aria-label="删除"]');
        if (!btns[index]) return false;
        btns[index].click();
        return true;
      },
      clickSheetDelete: function () {
        var btns = document.querySelectorAll('[role="menu"][aria-label="行操作"] button');
        for (var i = 0; i < btns.length; i++) {
          if ((btns[i].textContent || '').trim() === '删除') { btns[i].click(); return true; }
        }
        return false;
      },
      // 重大改变确认框：只认自研弹窗（aria-label 唯一标识），不与 LineActionSheet 混淆
      majorDialogEl: function () { return document.querySelector('[aria-label="确认重大改变"]'); },
      majorDialogOpen: function () { return api.majorDialogEl() !== null; },
      majorDialogText: function () { var el = api.majorDialogEl(); return el ? el.textContent : null; },
      majorDialogLineCount: function () { var el = api.majorDialogEl(); return el ? el.querySelectorAll('li').length : -1; },
      majorDialogDelta: function () {
        var el = api.majorDialogEl(); if (!el) return null;
        var m = (el.textContent || '').match(/[+-]?\\d+ ms/);
        return m ? m[0] : null;
      },
      _majorBtn: function (label) {
        var el = api.majorDialogEl(); if (!el) return null;
        var btns = el.querySelectorAll('button');
        for (var i = 0; i < btns.length; i++) {
          if ((btns[i].textContent || '').trim() === label) return btns[i];
        }
        return null;
      },
      clickMajorConfirm: function () { var b = api._majorBtn('确认'); if (!b) return false; b.click(); return true; },
      clickMajorCancel: function () { var b = api._majorBtn('取消'); if (!b) return false; b.click(); return true; },
      clickMajorClose: function () {
        var el = api.majorDialogEl(); if (!el) return false;
        var b = el.querySelector('button[aria-label="关闭"]'); if (!b) return false; b.click(); return true;
      },
      toggleMajorDontShow: function () {
        var el = api.majorDialogEl(); if (!el) return false;
        var c = el.querySelector('input[type="checkbox"]'); if (!c) return false;
        c.click(); return c.checked;
      },
      // 提示宿主（非模态，role=status）
      toastOpen: function () { return document.querySelector('[role="status"]') !== null; },
      toastText: function () { var el = document.querySelector('[role="status"]'); return el ? el.textContent : null; },
      toastSeq: function () { return toastStore.getState().seq; },
      // ================== 视口跟随 / 屏外箭头 观测（AL~AW） ==================
      kernelReady: function () { return _ensureAll(); },
      clockPatched: function () { return window.__clkPatched === true; },
      clockPatchError: function () { return window.__clkPatchError || null; },
      clockResumePatched: function () { return window.__clkResumePatched === true; },
      setClockMs: function (ms) { window.__clk = (ms || 0) / 1000; return window.__clk * 1000; },
      getClockMs: function () { return (window.__clk || 0) * 1000; },
      // 快照本身不含 viewStartMs：startMs 只能从 frame 镜像读
      viewInfo: function () {
        if (!_ensureAll()) return null;
        var s = _kernel.getSnapshot();
        return {
          startMs: _last.startMs,
          windowStartMs: s.windowStartMs,
          windowEndMs: s.windowEndMs,
          pixelsPerMs: s.pixelsPerMs,
          durationMs: s.durationMs,
          minPixelsPerMs: s.minPixelsPerMs,
          viewportWidthPx: s.viewportWidthPx,
        };
      },
      viewStartMs: function () { _startMirror(); return _last.startMs; },
      viewSeq: function () { return _last.seq; },
      // 绝对定位：zoomToFit 后 viewStart 恒为 0，故可用绝对 pan 达到目标起点
      setView: function (startMs, visibleMs) {
        if (!_ensureAll()) return null;
        _startMirror();
        _kernel.zoomToFit();
        var s = _kernel.getSnapshot();
        var W = s.viewportWidthPx;
        if (!(W > 0) || !(visibleMs > 0)) return null;
        _kernel.zoomAt(0, (W / visibleMs) / s.pixelsPerMs);
        var s2 = _kernel.getSnapshot();
        var pp = s2.pixelsPerMs;
        _kernel.panByPixels(startMs * pp);
        return { startMs: _last.startMs, pixelsPerMs: pp, viewportWidthPx: W, durationMs: s2.durationMs };
      },
      followTargetFor: function (ms) {
        if (!_ensureAll()) return null;
        var s = _kernel.getSnapshot();
        var target = _followRatiosFor ? _followRatiosFor(s.viewportWidthPx).target : _ftr;
        var raw = ms - (s.viewportWidthPx * target) / s.pixelsPerMs;
        var maxStart = Math.max(0, s.durationMs - s.viewportWidthPx / s.pixelsPerMs);
        return Math.max(0, Math.min(raw, maxStart));
      },
      // 应用纯函数：按视口取跟随比例（供断言直接测分支，不依赖实际播放）
      followRatios: function (width) {
        if (!_followRatiosFor) return null;
        return _followRatiosFor(width);
      },
      // 未打轴块的占位间隔（应用常量 DEFAULT_BLOCK_MS）
      defaultBlockMs: function () { return _defaultBlockMs; },
      // 字级虚拟时间的间隔（应用常量 WORD_CUT_DEFAULT_GAP_MS）
      wordCutGapMs: function () { return _wordCutGapMs; },
      setFollowPaused: function (b) { if (!_ensureAll()) return false; _kernel.setFollowPaused(!!b); return true; },
      snapView: function () { if (!_ensureAll()) return false; _kernel.snapViewToPlayhead(_adapters.audio.getCurrentTimeMs()); return true; },
      cancelFollowAnim: function () { if (!_ensureAll()) return false; _kernel.cancelFollowAnimation(); return true; },
      // ---- 音频观测 / 驱动 ----
      audioTimeMs: function () { return _ensureAll() ? _adapters.audio.getCurrentTimeMs() : null; },
      audioDurationMs: function () { return _ensureAll() ? _adapters.audio.getDurationMs() : null; },
      audioSpec: function () { return _ensureAll() ? _adapters.audio.getSpec() : null; },
      peakState: function () { return _ensureAll() ? _adapters.audio.getPeakState() : null; },
      peaks: function (s, e, b) {
        if (!_ensureAll()) return null;
        var p = _adapters.audio.getPeaks(s, e, b);
        return p ? 'ok:' + p.min.length : null;
      },
      isPlaying: function () { return store.getState().playback.isPlaying; },
      playAudio: function () { return _ensureAll() ? _adapters.audio.play() : null; },
      pauseAudio: function () { return _ensureAll() ? _adapters.audio.pause() : null; },
      seekAudio: function (ms) { return _ensureAll() ? _adapters.audio.seek(ms) : null; },
      // ---- 设置（hydrate 走白名单，用于验非法值回退） ----
      hydrateSettings: function (raw) {
        settingsStore.getState().hydrate(raw);
        return settingsStore.getState().settings;
      },
      // ---- viewStartMs 采样（frame 广播镜像） ----
      recordStart: function () { _startMirror(); _mrSamples = []; _mrStart = Date.now(); return _mrStart; },
      recSamples: function () { return _mrSamples.slice(); },
      recStop: function () { _mrStart = null; return _mrSamples.slice(); },
      recClear: function () { _mrSamples = []; return true; },
      // ---- DOM 定位 ----
      _rectOf: function (el) {
        if (!el) return null;
        var r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
      // 顶栏三个图标都是纯图标（无文字），一律按 data-* 契约定位
      importAudioButtonRect: function () {
        return api._rectOf(document.querySelector('[data-topbar-import]'));
      },
      importAudioMenuRect: function () {
        return api._rectOf(document.querySelector('[data-import-audio]'));
      },
      rulerRect: function () {
        var cs = document.querySelectorAll('canvas');
        for (var i = 0; i < cs.length; i++) {
          var cls = cs[i].className || '';
          if (cls.indexOf('cursor-col-resize') >= 0) {
            var r = cs[i].getBoundingClientRect();
            if (r.height > 0 && r.height <= 30) return api._rectOf(cs[i]);
          }
        }
        return null;
      },
      _scrollbarEls: function () {
        var ds = document.querySelectorAll('div');
        for (var i = 0; i < ds.length; i++) {
          var st = ds[i].style;
          if (st && st.height === '12px') {
            var th = ds[i].querySelector('div.rounded-full');
            if (th) return { track: ds[i], thumb: th };
          }
        }
        return null;
      },
      scrollbarTrackRect: function () { var e = api._scrollbarEls(); return api._rectOf(e && e.track); },
      scrollbarThumbRect: function () { var e = api._scrollbarEls(); return api._rectOf(e && e.thumb); },
      hintEl: function () { return document.querySelector('button[aria-label="跳转到屏幕外的播放头"]'); },
      resetEl: function () { return document.querySelector('button[aria-label="归位到播放头"]'); },
      hintDisplay: function () { var e = api.hintEl(); return e ? e.style.display : null; },
      hintOpacity: function () { var e = api.hintEl(); return e ? e.style.opacity : null; },
      hintVisible: function () { var e = api.hintEl(); return !!e && e.style.display !== 'none'; },
      hintMounted: function () { return api.hintEl() !== null; },
      hintText: function () { var e = api.hintEl(); return e ? e.textContent : null; },
      hintRect: function () { return api._rectOf(api.hintEl()); },
      hintHostRect: function () { var e = api.hintEl(); return api._rectOf(e && e.parentElement); },
      hintSide: function () {
        var e = api.hintEl();
        if (!e || e.style.display === 'none') return null;
        var host = api.hintHostRect();
        if (!host || host.width <= 0) return null;
        return api.hintRect().x < (host.left + host.width / 2) ? 'left' : 'right';
      },
      resetDisplay: function () { var e = api.resetEl(); return e ? e.style.display : null; },
      resetRect: function () { var e = api.resetEl(); return api._rectOf(e); },
      // 播放头层：className 含 will-change-transform，transform = translate3d(<x>px, 0, 0)
      playheadX: function () {
        var ds = document.querySelectorAll('div');
        for (var i = 0; i < ds.length; i++) {
          var cls = ds[i].className || '';
          if (cls.indexOf('will-change-transform') < 0) continue;
          var t = ds[i].style.transform || '';
          if (t.indexOf('translate3d') === 0) {
            var v = parseFloat(t.slice(t.indexOf('(') + 1, t.indexOf(',')));
            if (!isNaN(v)) return v;
          }
        }
        return null;
      },
      // ================== 音量滚轮 / 网格吸附 / 辅助线 / 设置面板（AY~BB） ==================
      volume: function () { return store.getState().playback.volume; },
      setVolume: function (v) { store.getState().setVolume(v); return store.getState().playback.volume; },
      volumeControlEl: function () { return document.querySelector('[data-volume-control] input[type="range"]'); },
      volumeControlRect: function () { return api._rectOf(api.volumeControlEl()); },
      // 对齐辅助线：inline display + dataset.snapMs（全程命令式，不落 React state）
      guideEl: function () { return document.querySelector('[data-snap-guide]'); },
      guideVisible: function () { var e = api.guideEl(); return !!e && e.style.display !== 'none'; },
      guideRect: function () { return api._rectOf(api.guideEl()); },
      guideTargetMs: function () {
        var e = api.guideEl();
        if (!e) return null;
        var v = e.dataset.snapMs;
        return v === undefined ? null : Number(v);
      },
      // 网格档位：与 LyricTrack 用同一 adaptiveGridMs + LABEL_MIN_GAP_PX 现算，不由 harness 猜测
      gridStepMs: function () {
        if (!_ensureAll()) return null;
        if (!_adaptiveGridMs || !(_labelMinGapPx > 0)) return null;
        var ppms = _kernel.getFrame().view.pixelsPerMs;
        if (!(ppms > 0)) return null;
        return _adaptiveGridMs(ppms, _labelMinGapPx);
      },
      // ---- 设置面板（固定搜索框 / 滚动内容区 / 固定 footer） ----
      openSettings: function () {
        var btn = document.querySelector('[data-topbar-settings]');
        if (btn === null) return false;
        btn.click();
        return true;
      },
      settingsPanelEl: function () { return document.querySelector('[data-settings-panel]'); },
      settingsPanelRect: function () { return api._rectOf(api.settingsPanelEl()); },
      settingsSearchEl: function () { return document.querySelector('[data-settings-search]'); },
      settingsSearchRect: function () { return api._rectOf(api.settingsSearchEl()); },
      settingsSearchSet: function (value) {
        var el = api.settingsSearchEl(); if (!el) return false;
        api._setNativeValue(el, value);
        return el.value;
      },
      settingsFooterEl: function () { return document.querySelector('[data-settings-footer]'); },
      settingsFooterRect: function () { return api._rectOf(api.settingsFooterEl()); },
      settingsScrollEl: function () { return document.querySelector('[data-settings-scroll]'); },
      settingsScrollSet: function (top) {
        var el = api.settingsScrollEl(); if (!el) return null;
        el.scrollTop = top;
        return el.scrollTop;
      },
      settingsScrollTop: function () { var el = api.settingsScrollEl(); return el ? el.scrollTop : null; },
      settingsVisibleItems: function () {
        var els = document.querySelectorAll('[data-settings-item]');
        var out = [];
        for (var i = 0; i < els.length; i++) out.push(els[i].getAttribute('data-settings-item'));
        return out;
      },
      settingsSelectOptions: function (id) {
        var el = document.querySelector('[data-settings-item="' + id + '"] select');
        if (!el) return null;
        var out = [];
        for (var i = 0; i < el.options.length; i++) {
          out.push({ value: el.options[i].value, label: (el.options[i].textContent || '').trim() });
        }
        return out;
      },
      settingsVisibleSections: function () {
        var els = document.querySelectorAll('[data-settings-section]');
        var out = [];
        for (var i = 0; i < els.length; i++) out.push(els[i].getAttribute('data-settings-section'));
        return out;
      },
      settingsItemChecked: function (id) {
        var el = document.querySelector('[data-settings-item="' + id + '"] input[type="checkbox"]');
        return el ? el.checked : null;
      },
      settingsItemDisabled: function (id) {
        var el = document.querySelector('[data-settings-item="' + id + '"] input[type="checkbox"]');
        return el ? el.disabled === true : null;
      },
      clickSettingsItem: function (id) {
        var el = document.querySelector('[data-settings-item="' + id + '"] input[type="checkbox"]');
        if (!el) return false;
        el.click();
        return true;
      },
      clickSettingsReset: function () {
        var footer = api.settingsFooterEl(); if (!footer) return false;
        var btns = footer.querySelectorAll('button');
        for (var i = 0; i < btns.length; i++) {
          if ((btns[i].textContent || '').trim() === '恢复默认') { btns[i].click(); return true; }
        }
        return false;
      },
      settingsResetInFooter: function () {
        var footer = api.settingsFooterEl(); if (!footer) return false;
        var btns = footer.querySelectorAll('button');
        for (var i = 0; i < btns.length; i++) {
          if ((btns[i].textContent || '').trim() === '恢复默认') return true;
        }
        return false;
      },
      // ================== BX / BY：列表全选 + 拖拽时间戳实时预览 ==================
      lineRowEl: function (id) { return document.querySelector('li[data-line-row="' + id + '"]'); },
      lineCheckboxEl: function (id) {
        var row = api.lineRowEl(id);
        return row ? row.querySelector('input[type="checkbox"][data-line-select="' + id + '"]') : null;
      },
      lineCheckboxState: function (id) {
        var el = api.lineCheckboxEl(id);
        return el ? { checked: el.checked, indeterminate: el.indeterminate } : null;
      },
      lineCheckboxRect: function (id) {
        var el = api.lineCheckboxEl(id);
        if (!el) return null;
        // 热区是 checkbox 的 label（24×24），视觉盒只有 16×16
        var r = (el.parentElement || el).getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      },
      clickLineCheckbox: function (id) {
        var el = api.lineCheckboxEl(id);
        if (!el) return false;
        el.click();
        return true;
      },
      lineRowRect: function (id) {
        var row = api.lineRowEl(id);
        return row ? api._rectOf(row) : null;
      },
      selectAllEl: function () { return document.querySelector('input[data-line-select-all]'); },
      selectAllState: function () {
        var el = api.selectAllEl();
        return el ? { checked: el.checked, indeterminate: el.indeterminate } : null;
      },
      selectAllRect: function () { return api._rectOf(api.selectAllEl()); },
      selectAllHitTest: function () {
        var el = api.selectAllEl();
        if (!el) return false;
        var r = el.getBoundingClientRect();
        var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit === el || (hit !== null && el.contains(hit));
      },
      panelHeaderMetrics: function () {
        var el = api.selectAllEl();
        if (!el) return null;
        var header = el.closest('header');
        if (!header) return null;
        var title = header.querySelector('h2');
        var tr = title ? title.getBoundingClientRect() : null;
        var sr = el.getBoundingClientRect();
        var overlap = tr
          ? !(tr.right <= sr.left || sr.right <= tr.left || tr.bottom <= sr.top || sr.bottom <= tr.top)
          : null;
        return {
          scrollWidth: header.scrollWidth,
          clientWidth: header.clientWidth,
          title: tr ? { left: tr.left, top: tr.top, width: tr.width, height: tr.height } : null,
          box: { left: sr.left, top: sr.top, width: sr.width, height: sr.height },
          overlap: overlap,
        };
      },
      rowLeadMetrics: function (id) {
        var el = api.lineCheckboxEl(id);
        if (!el) return null;
        var label = el.parentElement;
        var wrap = label ? label.parentElement : null;
        var indexSpan = wrap ? wrap.children[1] : null;
        if (!label || !indexSpan) return null;
        var lr = label.getBoundingClientRect();
        var ir = indexSpan.getBoundingClientRect();
        return { labelRight: lr.right, indexLeft: ir.left, indexWidth: ir.width };
      },
      rowLeadAlignMetrics: function (id) {
        var el = api.lineCheckboxEl(id);
        if (!el) return null;
        var label = el.parentElement;
        var wrap = label ? label.parentElement : null;
        var indexSpan = wrap ? wrap.children[1] : null;
        var row = wrap ? wrap.parentElement : null;
        var btn = row ? row.children[1] : null;
        var timeSpan = btn ? btn.querySelector('[data-preview-time]') : null;
        var textWrap = btn ? btn.children[1] : null;
        var lyricSpan = textWrap ? textWrap.children[0] : null;
        if (!indexSpan || !timeSpan || !lyricSpan) return null;
        // 文本用 Range 取「文字行盒」：span 自带的 padding 不能算进中线
        function textCenterY(node) {
          var range = document.createRange();
          range.selectNodeContents(node);
          var r = range.getBoundingClientRect();
          return r.top + r.height / 2;
        }
        function boxCenterY(node) {
          var r = node.getBoundingClientRect();
          return r.top + r.height / 2;
        }
        return {
          checkboxCenterY: boxCenterY(el),
          indexCenterY: textCenterY(indexSpan),
          timeCenterY: textCenterY(timeSpan),
          lyricCenterY: textCenterY(lyricSpan),
        };
      },
      clickSelectAll: function () { var el = api.selectAllEl(); if (!el) return false; el.click(); return true; },
      panelScroller: function () {
        var row = document.querySelector('li[data-line-row]');
        if (!row) return null;
        var ul = row.parentElement;
        return ul ? ul.parentElement : null;
      },
      panelScrollInfo: function () {
        var sc = api.panelScroller();
        if (!sc) return null;
        return { scrollTop: sc.scrollTop, maxTop: sc.scrollHeight - sc.clientHeight };
      },
      setPanelScrollTop: function (top) {
        var sc = api.panelScroller();
        if (!sc) return false;
        sc.scrollTop = top;
        return sc.scrollTop;
      },
      rowTextMetrics: function (id) {
        var row = api.lineRowEl(id);
        if (!row) return null;
        var t = row.querySelector('span.truncate') || row.querySelector('[role="button"]');
        if (!t) return null;
        return { scrollWidth: t.scrollWidth, clientWidth: t.clientWidth };
      },
      /** 时间轴块内所见的时间码文本（[data-preview-time]） */
      previewText: function (id) {
        var el = api.block(id);
        if (!el) return null;
        var s = el.querySelector('[data-preview-time]');
        return s ? (s.textContent || '').trim() : null;
      },
      /** 列表行时间列的全部文本 */
      rowTimes: function (id) {
        var row = api.lineRowEl(id);
        if (!row) return [];
        var nodes = row.querySelectorAll('[data-preview-time]');
        var out = [];
        for (var i = 0; i < nodes.length; i++) out.push((nodes[i].textContent || '').trim());
        return out;
      },
      rowFirstTime: function (id) { var a = api.rowTimes(id); return a.length ? a[0] : null; },
      roleButtonCount: function (id) {
        var row = api.lineRowEl(id);
        return row ? row.querySelectorAll('[role="button"]').length : -1;
      },
      /** 焦点是否停在某行的 checkbox 上 */
      focusIsLineCheckbox: function (id) {
        var el = api.lineCheckboxEl(id);
        return !!el && document.activeElement === el;
      },
      settingsEmpty: function () { return document.querySelector('[data-settings-empty]') !== null; }
    };
    window.__lrc = api;
    window.__bootReady = true;
  })().catch(function (e) { window.__bootError = String((e && e.stack) || e); });
})();
`

/*
 * 假时钟注入（新文档、页面脚本之前执行）。
 * 只覆盖 AudioContext.prototype.currentTime 的 getter，让音频适配器读到 harness 可控时钟；
 * 其余（decodeAudioData / createBufferSource / onended）保持真实实现 → 真实 tick（16ms）。
 */
const CLOCK_BOOTSTRAP = `
(() => {
  window.__clk = 0;
  window.__clkPatched = false;
  window.__clkPatchError = null;
  window.__clkResumePatched = false;
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { window.__clkPatchError = 'no AudioContext'; return; }
    var proto = AC.prototype;
    // currentTime 的 getter 可能挂在基类（BaseAudioContext）上，沿原型链找
    var desc = null, o = proto;
    while (o && !desc) {
      desc = Object.getOwnPropertyDescriptor(o, 'currentTime');
      if (!desc) o = Object.getPrototypeOf(o);
    }
    if (desc && typeof desc.get === 'function') {
      Object.defineProperty(proto, 'currentTime', { configurable: true, get: function () { return window.__clk; } });
      window.__clkPatched = true;
    } else {
      window.__clkPatchError = 'no currentTime getter on prototype chain';
    }
    if (typeof AC.prototype.resume === 'function') {
      AC.prototype.resume = function () { return Promise.resolve(); };
      window.__clkResumePatched = true;
    }
  } catch (e) {
    window.__clkPatchError = String((e && e.message) || e);
  }
})();
`

const TESTS = [
  ['A', '多选拖动 → 一条 selection-offset 整组等量位移', testA],
  ['B', '拖动中零 store 写入', testB],
  ['C', '拖动中命令式 transform 生效', testC],
  ['D', '松手后命令式样式清理', testD],
  ['E', '单块已打轴拖动 → manual-nudge', testE],
  ['F', '单块未打轴拖动 → manual-timestamp（二.8）', testF],
  ['G', '阈值内点击 → 普通单选 + 零日志（零.3）', testG],
  ['H', 'Ctrl 点击 → toggle 增/减选', testH],
  ['I', 'Shift 点击 → 范围选（同类型成员）', testI],
  ['J', 'blocked → not-allowed / 不位移 / 零日志 / 选区不变', testJ],
  ['K', 'blocked 未越阈值 → 当普通点击派发', testK],
  ['L', '无修饰键点未选中块 → 归位单选并只动该块', testL],
  ['M', '方向键多选微调 → selection-offset；单选 → manual-nudge', testM],
  ['N', '选择层去类型化：Ctrl toggle 异类 / Shift 范围跨类型全纳入', testN],
  ['O', '拖动入口集合级：混合集合 not-allowed；纯已打轴整组', testO],
  ['P', '微调入口判定：混合拒绝 / 已打轴整组 / 未打轴·无选中静默', testP],
  ['Q', '多选删除：一条 remove-line / 一次撤销 / Backspace 别名', testQ],
  ['R', '输入框优先：⋮ 弹窗聚焦输入框 / 注入 textarea，Delete 均不生效', testR],
  ['S', '多选/单行删除落点：Delete 直接落「无选中」（三字段全清，不挑最近剩余）', testS],
  ['T', '多选上下文 + 单行按钮删除：removeLine 落点（active 落最近剩余）与 Delete 路径分开验', testT],
  ['U', '导出链：demo 不再空 + 打轴/偏移反映（buildExportText 走回放）', testU],
  ['V', '导出精度统一：两位 vs 三位（行级 / 字级同受控）', testV],
  ['W', '导出：删除行不写、文本编辑仍反映', testW],
  ['X', '设置持久化：默认三位 / 更新写回 / 非法值白名单回退', testX],
  ['Y', '重大改变确认框：多选拖动先弹框、零落盘；点确认才落 selection-offset', testY],
  ['Z', '确认框取消路径：取消按钮 / Esc 均不落盘、块弹回原位', testZ],
  ['AA', '弹窗勾选「以后不再显示」：关总开关并持久化；再拖不弹、立即落盘', testAA],
  ['AB', '拒绝提示 toast：blocked 拖动/混合微调提示、~3.5s 消失、同文案去重', testAB],
  ['AC', '行级时间输入：纯数字=秒；保存后归一化呈现（大数进位）', testAC],
  ['AD', '归一化时机：编辑/失焦不改写原文，保存时才归一化', testAD],
  ['AE', '清空行级时间：只清时间、保留字级切分（槽位仍在，显示未打轴）', testAE],
  ['AF', '清空一步撤销：行时间与字级时间一并复原', testAF],
  ['AG', '非法输入被拒：aria-invalid / 保存禁用 / 不落盘', testAG],
  ['AH', '导出防复活：清空后该行导出为纯文本（无行级/字级标签）', testAH],
  ['AI', '日志展示：清空显示「清空时间戳」而非「无时间变化」', testAI],
  ['AJ', '字级时间输入：同一解析规则（纯数字=秒），保存后归一化呈现', testAJ],
  ['AK', '改行级时间：字级跟随平移（原字级 + 行级增量）', testAK],
  ['PRE', 'preflight：假时钟 + 真实静音 WAV 导入 + preparePeaks', testPRE],
  ['AL', '跟随触发：屏内越过 0.8W → 平滑翻页（有中间值）', testAL],
  ['AM', '跟随触发：播放头已在屏外 → 直接跳（无中间值）', testAM],
  ['AN', '跟随不重复翻页：单调不减、不冲过目标', testAN],
  ['AO', '动画进行中手势打断 → 立即停在当前位置', testAO],
  ['AP', '拖块挂起：snap 松手拉回 / pause 松手不拉回', testAP],
  ['AQ', 'B 模式 + 滚轮平移 → followPaused；再按播放不瞬移（A 对照拉回）', testAQ],
  ['AR', 'B 模式 + 滚动条拖拽 → followPaused；再按播放不瞬移（A 对照拉回）', testAR],
  ['AS', 'B 模式归位：箭头/归位按钮 → 拉回动画 + 恢复跟随', testAS],
  ['AT', '屏外箭头出现/消失/侧别（含归位同步）', testAT],
  ['AU', '箭头拖动：往里可拖、反向不动、拖动中保持挂载', testAU],
  ['AV', '设置：默认值 / 持久化 / 非法值白名单回退', testAV],
  ['AW', '平移视窗 → 暂停音频（滚轮 + 滚动条；缩放不触发）', testAW],
  ['AX', '移动播放头 → 暂停音频（尺子 + 箭头；缩放/打轴不触发）', testAX],
  ['AY', '音量滚轮：同向累加 / 反向清零 / 保留余数 / 边界 clamp', testAY],
  ['AZ', '网格吸附：仅网格贴合 / 超阈值不吸 / 总开关优先 / 视窗越界裁剪', testAZ],
  ['BA', '吸附对齐辅助线：命中显示对齐 / 未命中隐藏 / 高度=轨道高', testBA],
  ['BB', '设置面板：固定搜索与 footer / 过滤 / 吸附四项 / 既有项回归', testBB],
  ['BC', '设置：元数据前缀 mode 三态迁移（boot 读盘 + store 白名单）', testBC],
  ['BD', '字级清空导出：D4 链式向前继承（首字落行级 / 中间字落前一字 / 整行全清仍带标签 / 链头无行级跳过标签）', testBD],
  ['BE', '行首拖动：热区改行首时间、拖动中字卡不动、松手推平被越过的字卡', testBE],
  ['BF', '确认时机：正文输入即确认 / 行级保存时确认（含草案缺口）', testBF],
  ['BG', '弹窗内勾选「以后用 toast 提示」：写对应设置项、本次照常执行、下次只 toast', testBG],
  ['BH', '全局 Tab 焦点循环：行编辑 / 文本导入 textarea / 双开切分 / 双开确认框', testBH],
  ['BI', '字级空格打轴：行级+首字同条日志 / 一步撤销 / 末字换行 / 上下键按字 / 缩放无关', testBI],
  ['BJ', '时间三位毫秒：行级标签 / 放大态 chip / 缩小态字卡条溢出可横向滚动', testBJ],
  ['BK', '点行落游标 / 左右键字级微调 / 字卡条死区跟随滚动', testBK],
  ['BL', '行首拖动接吸附：吸本行首字不推平 / 关吸附越过首字推平', testBL],
  ['BM', 'Word 导入接线：菜单项可点、隐藏 input 的 accept 含 .docx', testBM],
  ['BN', '窄屏结构：隐藏活动栏 / 播放条入主内容列 / 单实例 / 顶栏折叠回归锁 / 恢复桌面视口', testBN],
  ['BO', '日志头部：全选 / 计数 / 撤销所选 / Ctrl+Z 接线与 checkbox 豁免', testBO],
  ['BP', '日志筛选折叠弹层 / 顶栏冗余入口清理', testBP],
  ['BQ', '波形空状态蒙版：无音频时可点击导入 / 导入后消失 / 顶栏不再提示', testBQ],
  ['BR', '全局拖拽导入：蒙版显隐 / 真实 .lrc 导入 / 不支持格式 toast', testBR],
  ['BS', '移动端底部抽屉：无遮罩 / 拖拽吸附 / 拖到底关闭', testBS],
  ['BT', '移动端操作面板：按钮集合 / 速率档位 / 拖到底关闭', testBT],
  ['BU', '移动端高度分割线：初始 50% / 拖拽跟手 / 双侧 35–70 夹紧 / 桌面不渲染', testBU],
  ['BV', '移动端日志抽屉：真实面板 / 单滚动容器 / 表头固定 / 触屏尺寸 / 筛选弹层与遮罩 / 30vh 不塌陷', testBV],
  ['BW', '移动端触屏手势：波形单指平移 / 滑条拇指拖动 / 双指缩放 / 页面不缩放 / 桌面零变化', testBW],
  ['BX', '歌词列表行首多选框 + 标题行全选（桌面 / 移动共用同一组件）', testBX],
  ['BY', '拖拽中块内 / 列表时间戳实时跟随位移（零 React 重渲染）', testBY],
  ['BZ', '歌词列表标题行整体偏移：输入框 + 移动按钮接到 moveLinesByOffset', testBZ],
  ['SA', '会话持久化：自动保存 / 刷新恢复 / 音频与设置', testSA],
  ['SB', '工程文件导出/导入', testSB],
  ['CA', '字级虚拟时间：首字落行级 / 后续 +200 / 不越下一块 / 不落盘不写日志', testCA],
]

async function main() {
  const only = process.argv.slice(2)
  const cdp = await connect()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  })
  // 假时钟必须比 app 脚本更早打补丁 → 同一新文档注入，顺序在 BOOTSTRAP 之前
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK_BOOTSTRAP })
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: BOOTSTRAP })
  // 真实文件入口：拦截文件选择框，直接塞入本地静音 WAV
  await cdp.send('DOM.enable')
  await cdp.send('Page.setInterceptFileChooserDialog', { enabled: true })

  // 运行前清掉持久化设置：reset 只重载页面、不清 localStorage，
  // 否则上一轮结尾（如 BB.e）写入的设置会污染本轮早期「默认值」断言（如 X）。
  await cdp.send('Page.navigate', { url: APP + '?clean=' + Date.now() })
  await cdp.waitEvent('Page.loadEventFired').catch(() => {})
  await waitReady(cdp)
  await ev(cdp, `localStorage.removeItem('lrc-editor:lrc-editor/settings')`)

  const all = []
  const timings = []
  let resetTotalMs = 0
  let testTotalMs = 0
  for (const [id, title, fn] of TESTS) {
    if (only.length > 0 && !only.includes(id)) continue
    const checks = []
    console.log(`\n=== ${id}. ${title} ===`)
    const startMs = performance.now()
    let resetDoneMs = startMs
    try {
      await reset(cdp)
      resetDoneMs = performance.now()
      await fn(cdp, checks)
    } catch (e) {
      // reset 自身抛错时，把已耗时都算进 reset 段，test 段为 0
      if (resetDoneMs === startMs) resetDoneMs = performance.now()
      assert(checks, `${id}.异常`, false, String((e && e.message) || e))
    }
    const endMs = performance.now()
    const resetMs = resetDoneMs - startMs
    const testMs = endMs - resetDoneMs
    resetTotalMs += resetMs
    testTotalMs += testMs
    timings.push({ id, ms: resetMs + testMs })
    for (const c of checks) {
      const tag = c.ok ? 'PASS' : 'FAIL'
      console.log(`  [${tag}] ${c.name}${c.detail ? '  :: ' + c.detail : ''}`)
      all.push(c)
    }
    const failed = checks.filter((c) => !c.ok).length
    console.log(
      `  -- ${id}: ${checks.length - failed}/${checks.length} 通过  reset ${(resetMs / 1000).toFixed(2)}s  test ${(testMs / 1000).toFixed(2)}s`,
    )
  }

  const total = all.length
  const passed = all.filter((c) => c.ok).length
  console.log(`\n================ 汇总 ================`)
  console.log(`断言总数 ${total}，通过 ${passed}，失败 ${total - passed}`)
  if (total - passed > 0) {
    console.log('\n失败明细:')
    for (const c of all) if (!c.ok) console.log(`  [FAIL] ${c.name}  :: ${c.detail}`)
  }
  const runTotalMs = resetTotalMs + testTotalMs
  console.log(
    `总耗时 ${(runTotalMs / 1000).toFixed(2)}s（reset ${(resetTotalMs / 1000).toFixed(2)}s + test ${(testTotalMs / 1000).toFixed(2)}s）`,
  )
  console.log(`reset 总耗时占比 ${runTotalMs > 0 ? ((resetTotalMs / runTotalMs) * 100).toFixed(1) : '0.0'}%`)
  const slowest = [...timings].sort((a, b) => b.ms - a.ms).slice(0, 8)
  console.log(
    `最慢 ${slowest.length} 组: ${slowest.map((t) => `${t.id} ${(t.ms / 1000).toFixed(2)}s`).join('  |  ')}`,
  )
  process.exit(total - passed > 0 ? 1 : 0)
}

main().catch((e) => {
  console.error('FATAL', e)
  process.exit(2)
})

