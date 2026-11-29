// LRC-Editor 多选拖动：A~M（第一批/第二批拖动回归）+ N~S（选择层去类型化 / 入口拒绝 / 多选删除）+ T（单行删除同步集合）
// + AL~AW（视口跟随平滑动画 / 屏外播放头箭头 / 三项设置）
// 运行: node run.mjs   （可传测试 id，如 `node run.mjs N O`）
import process from 'node:process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const PORT = Number(process.env.LRC_CDP_PORT ?? 9333)
const APP = `http://localhost:${process.env.LRC_DEV_PORT ?? 5177}/`
const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const J = (v) => JSON.stringify(v)
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/* ----------------------------- CDP client ----------------------------- */
class Client {
  constructor(ws) {
    this.ws = ws
    this.nextId = 1
    this.waiters = new Map()
    this.eventWaiters = new Map()
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id !== undefined) {
        const w = this.waiters.get(msg.id)
        if (w) {
          this.waiters.delete(msg.id)
          if (msg.error) w.reject(new Error(JSON.stringify(msg.error)))
          else w.resolve(msg.result)
        }
      } else if (msg.method) {
        const list = this.eventWaiters.get(msg.method)
        if (list && list.length) list.shift().resolve(msg.params)
      }
    })
  }
  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.waiters.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  waitEvent(method, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const list = this.eventWaiters.get(method) ?? []
      list.push({ resolve })
      this.eventWaiters.set(method, list)
      setTimeout(() => reject(new Error('timeout waiting ' + method)), timeoutMs)
    })
  }
}

async function connect() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
  const targets = await res.json()
  const page = targets.find((t) => t.type === 'page')
  if (!page) throw new Error('no page target on ' + PORT)
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  return new Client(ws)
}

async function ev(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  if (r.exceptionDetails) {
    throw new Error('eval error: ' + (r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)))
  }
  return r.result.value
}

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
    // 网格吸附：档位换算与刻度尺共用 adaptiveGridMs + LABEL_MIN_GAP_PX，禁止在 harness 里硬编码
    var _adaptiveGridMs = null;
    var _labelMinGapPx = null;
    if (constUrl) {
      try {
        var constMod2 = await import(constUrl);
        if (typeof constMod2.LABEL_MIN_GAP_PX === 'number') _labelMinGapPx = constMod2.LABEL_MIN_GAP_PX;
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
        var raw = ms - (s.viewportWidthPx * _ftr) / s.pixelsPerMs;
        var maxStart = Math.max(0, s.durationMs - s.viewportWidthPx / s.pixelsPerMs);
        return Math.max(0, Math.min(raw, maxStart));
      },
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

/* ------------------------------- helpers ------------------------------ */
function mouse(cdp, type, x, y, o = {}) {
  return cdp.send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button: o.button ?? 'left',
    buttons: o.buttons ?? (type === 'mouseReleased' ? 0 : 1),
    clickCount: o.clickCount ?? 1,
    modifiers: o.modifiers ?? 0,
    pointerType: 'mouse',
  })
}

async function keyPress(cdp, code, key, vk, modifiers = 0) {
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers,
  })
  await sleep(10)
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers,
  })
  await sleep(30)
}

/** Tab / Shift+Tab（Shift = 8）。原生焦点遍历由 CDP rawKeyDown 触发。 */
async function pressTab(cdp, shift = false) {
  await keyPress(cdp, 'Tab', 'Tab', 9, shift ? 8 : 0)
}

async function waitReady(cdp) {
  for (let i = 0; i < 400; i++) {
    let s
    try {
      s = await ev(cdp, 'window.__bootError ? ("err:" + window.__bootError) : (window.__bootReady === true ? "ready" : "wait")')
    } catch {
      s = 'wait'
    }
    if (s === 'ready') return
    if (typeof s === 'string' && s.startsWith('err:')) throw new Error(s)
    await sleep(50)
  }
  throw new Error('boot timeout')
}

async function reset(cdp) {
  // 视口基准必须每次重置：BN 组会临时模拟 375×667 手机视口，
  // 若异常中断未恢复，会静默影响后续所有组（左右面板是否渲染）。
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  })
  const loaded = cdp.waitEvent('Page.loadEventFired').catch(() => {})
  await cdp.send('Page.navigate', { url: APP + '?run=' + Date.now() })
  await loaded
  await waitReady(cdp)
  // 稳定一帧（等 layout / ResizeObserver 完成首次 fit）
  await sleep(150)
}

async function readState(cdp, ids) {
  const [l0, l1, l2, l3] = ids
  return ev(
    cdp,
    `({ n: __lrc.logLen(),
        times: { l0: __lrc.times(${J(l0)}), l1: __lrc.times(${J(l1)}), l2: __lrc.times(${J(l2)}), l3: __lrc.times(${J(l3)}) },
        sel: __lrc.sel(),
        version: __lrc.state().document.version })`,
  )
}

function assert(checks, name, cond, detail = '') {
  checks.push({ name, ok: !!cond, detail })
}

async function clickBlock(cdp, id, modifiers = 0) {
  const p = await ev(cdp, `__lrc.point(${J(id)})`)
  if (!p) throw new Error('no rect for ' + id)
  const x = Math.round(p.x)
  const y = Math.round(p.y)
  const hit = await ev(cdp, `__lrc.elementAt(${x}, ${y})`)
  if (hit !== id) throw new Error(`click miss: at (${x},${y}) hit=${hit}, want ${id}`)
  await mouse(cdp, 'mousePressed', x, y, { modifiers, buttons: 1 })
  await sleep(15)
  await mouse(cdp, 'mouseReleased', x, y, { modifiers, buttons: 0 })
  await sleep(35)
}

/** 按下 → 两次 move 越过阈值 → 可选 mid 观测 → 松手。 */
async function dragBlock(cdp, id, dx, mid) {
  const p = await ev(cdp, `__lrc.point(${J(id)})`)
  if (!p) throw new Error('no rect for ' + id)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  const hit = await ev(cdp, `__lrc.elementAt(${x0}, ${y0})`)
  if (hit !== id) throw new Error(`drag miss: at (${x0},${y0}) hit=${hit}, want ${id}`)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + Math.round(dx / 2), y0, { buttons: 1, button: 'left' })
  await sleep(15)
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(20)
  if (mid) await mid()
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
  return { x0, y0, x1: x0 + dx }
}

/**
 * 行首拖动：起拖点落在块左缘 4px 热区内（left + 2px，即 `point(id, -8)`）。
 * 与 {@link dragBlock} 同节奏（press → 半程 → 全程 → 可选观测 → release），
 * 但起拖点必须命中 `[data-line-start-handle]`，否则抛错（避免误走整块拖动）。
 */
async function dragBlockEdge(cdp, id, dx, mid) {
  const p = await ev(cdp, `__lrc.point(${J(id)}, -8)`)
  if (!p) throw new Error('no rect for ' + id)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  const hit = await ev(cdp, `__lrc.elementAt(${x0}, ${y0})`)
  if (hit !== id) throw new Error(`edge drag miss: at (${x0},${y0}) hit=${hit}, want ${id}`)
  const onHandle = await ev(
    cdp,
    `(function(){var el=document.elementFromPoint(${x0},${y0});return !!(el&&el.closest('[data-line-start-handle]'))})()`,
  )
  if (onHandle !== true) throw new Error(`edge drag miss handle: at (${x0},${y0})`)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + Math.round(dx / 2), y0, { buttons: 1, button: 'left' })
  await sleep(15)
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(20)
  if (mid) await mid()
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
  return { x0, y0, x1: x0 + dx }
}

/** 块内首张字卡的屏幕左缘（px），用于验证「框动字不动」。 */
const chipLeftExpr = (id) =>
  `(function(){var b=__lrc.block(${J(id)});if(!b)return null;var c=b.querySelector('[data-word-chip]');return c?c.getBoundingClientRect().left:null})()`

/** 块内 word 内层容器的 inline transform（反向位移的观测点）。 */
const wordInnerTransformExpr = (id) =>
  `(function(){var b=__lrc.block(${J(id)});if(!b)return null;var d=b.querySelector('[data-word-inner]');return d?d.style.transform:null})()`

/**
 * 点击可见行 index 的删除按钮（走单行 removeLine）。
 * 行内「删除」按钮仅在面板不窄时渲染；收窄时回退到 ⋮ 弹窗底部菜单。
 * 两条路径都真实触发 onClick -> removeLine(line.id)。
 * @returns {'inline'|'sheet'} 实际走到的路径
 */
async function deleteRow(cdp, index) {
  const count = await ev(cdp, '__lrc.rowDeleteCount()')
  if (count > index) {
    const ok = await ev(cdp, `__lrc.clickInlineDelete(${index})`)
    if (!ok) throw new Error('inline delete click failed: index=' + index)
    await sleep(60)
    return 'inline'
  }
  const opened = await ev(cdp, `__lrc.openSheet(${index})`)
  if (opened < 0) throw new Error('openSheet failed: index=' + index)
  await sleep(200)
  const ok = await ev(cdp, '__lrc.clickSheetDelete()')
  if (!ok) throw new Error('sheet delete click failed: index=' + index)
  await sleep(60)
  return 'sheet'
}

/* ------------- AL~AW：视口跟随 / 屏外箭头 验收基础设施 ------------- */

/** 静音 WAV 路径：8kHz / 16bit / mono / 60s，data 全零 = 静音。 */
const WAV_PATH = path.join(os.tmpdir(), 'lrc-cdp', 'silence-60s.wav')

/** 生成静音 WAV（幂等）：真实 decode 得真 buffer，走真实文件入口导入。 */
function ensureSilenceWav() {
  fs.mkdirSync(path.dirname(WAV_PATH), { recursive: true })
  if (fs.existsSync(WAV_PATH) && fs.statSync(WAV_PATH).size > 44) return WAV_PATH
  const sampleRate = 8000
  const channels = 1
  const bits = 16
  const dataSize = sampleRate * 60 * channels * (bits / 8)
  const buf = Buffer.alloc(44 + dataSize) // 全零即静音
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8, 'ascii')
  buf.write('fmt ', 12, 'ascii')
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(channels, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * channels * (bits / 8), 28) // byteRate
  buf.writeUInt16LE(channels * (bits / 8), 32) // blockAlign
  buf.writeUInt16LE(bits, 34)
  buf.write('data', 36, 'ascii')
  buf.writeUInt32LE(dataSize, 40)
  fs.writeFileSync(WAV_PATH, buf)
  return WAV_PATH
}

/**
 * 点顶栏「导入」图标 → 二级菜单「导入音频文件」→ 拦截文件选择框 →
 * 塞入静音 WAV（真实 decode 路径）。
 *
 * 顶栏已统一为纯图标 + 二级下拉，所以必须两次点击：先开菜单、再点条目。
 */
async function importAudio(cdp) {
  ensureSilenceWav()
  const rect = await ev(cdp, '__lrc.importAudioButtonRect()')
  if (!rect) throw new Error('import audio button not found')
  const x = Math.round(rect.x)
  const y = Math.round(rect.y)
  await mouse(cdp, 'mousePressed', x, y, { buttons: 1 })
  await mouse(cdp, 'mouseReleased', x, y, { buttons: 0 })
  await sleep(100)

  const itemRect = await ev(cdp, '__lrc.importAudioMenuRect()')
  if (!itemRect) throw new Error('import audio menu item not found')
  const ix = Math.round(itemRect.x)
  const iy = Math.round(itemRect.y)
  const chooser = cdp.waitEvent('Page.fileChooserOpened', 12000).catch(() => null)
  await mouse(cdp, 'mousePressed', ix, iy, { buttons: 1 })
  await mouse(cdp, 'mouseReleased', ix, iy, { buttons: 0 })
  const params = await chooser
  if (params && params.backendNodeId) {
    await cdp.send('DOM.setFileInputFiles', { files: [WAV_PATH], backendNodeId: params.backendNodeId })
    return 'chooser'
  }
  // 兜底：直接找页面上的隐藏 input[type=file]
  const doc = await cdp.send('DOM.getDocument', { depth: -1 })
  const q = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' })
  if (!q || !q.nodeId) throw new Error('no file input for fallback')
  await cdp.send('DOM.setFileInputFiles', { files: [WAV_PATH], nodeId: q.nodeId })
  return 'fallback'
}

/** 等音频时长就绪 + 峰值金字塔 ready。返回时长（ms）。 */
async function waitAudioReady(cdp, timeoutMs = 12000) {
  const t0 = Date.now()
  let dur = 0
  while (Date.now() - t0 < timeoutMs) {
    dur = await ev(cdp, '__lrc.audioDurationMs()')
    if (typeof dur === 'number' && dur > 0) break
    await sleep(100)
  }
  if (!(dur > 0)) throw new Error('audio duration not ready')
  const t1 = Date.now()
  while (Date.now() - t1 < timeoutMs) {
    const st = await ev(cdp, '__lrc.peakState()')
    if (st === 'ready') return dur
    if (st === 'error') throw new Error('peak build error')
    await sleep(100)
  }
  throw new Error('peak build timeout')
}

/** 导入静音 WAV 并等到时长 / 峰值都就绪。 */
async function setupAudio(cdp) {
  await importAudio(cdp)
  return waitAudioReady(cdp)
}

/** 把假时钟对准 atMs 并开始播放（真实 16ms tick）。 */
async function armPlayback(cdp, atMs) {
  await ev(cdp, `__lrc.setClockMs(${atMs})`)
  await ev(cdp, '__lrc.pauseAudio()')
  await ev(cdp, `__lrc.seekAudio(${atMs})`)
  await ev(cdp, '__lrc.playAudio()')
  for (let i = 0; i < 40; i++) {
    if (await ev(cdp, '__lrc.isPlaying()')) return true
    await sleep(25)
  }
  return false
}

/** 推进假时钟并等真实 tick 把视口 / 箭头刷到新状态。 */
async function advanceTo(cdp, targetMs, settleMs = 320) {
  await ev(cdp, `__lrc.setClockMs(${targetMs})`)
  await sleep(settleMs)
}

/** 绝对设定视口：起点 startMs + 可见 visibleMs；返回落定后的实际参数。 */
async function setView(cdp, startMs, visibleMs) {
  const req = await ev(cdp, `__lrc.setView(${startMs}, ${visibleMs})`)
  await sleep(60)
  const info = await ev(cdp, '__lrc.viewInfo()')
  return { req, info }
}

/** 真实滚轮；不设 button（滚轮不是按键）。 */
async function wheelAt(cdp, x, y, deltaX, deltaY, modifiers = 0) {
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel', x, y, deltaX, deltaY, modifiers, pointerType: 'mouse',
  })
}

function pressAt(cdp, x, y, modifiers = 0) {
  return mouse(cdp, 'mousePressed', x, y, { buttons: 1, modifiers })
}

function moveTo(cdp, x, y, modifiers = 0) {
  return mouse(cdp, 'mouseMoved', x, y, { buttons: 1, button: 'left', modifiers })
}
function releaseAt(cdp, x, y, modifiers = 0) {
  return mouse(cdp, 'mouseReleased', x, y, { buttons: 0, modifiers })
}

/**
 * 真实触摸事件（需先 `Emulation.setTouchEmulationEnabled`）。
 *
 * `points` 是**当前全部按下**的手指；`touchEnd` / `touchCancel` 一律传空数组，
 * 由浏览器按缓存位置抬起（与 Puppeteer Touchscreen 同口径）。
 */
function touch(cdp, type, points) {
  return cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p) => ({
      x: p.x, y: p.y, id: p.id ?? 0, radiusX: 4, radiusY: 4, force: 1,
    })),
  })
}

async function touchStart(cdp, points) {
  await touch(cdp, 'touchStart', points)
  await sleep(40)
}

async function touchMove(cdp, points) {
  await touch(cdp, 'touchMove', points)
  await sleep(30)
}

async function touchEnd(cdp) {
  await touch(cdp, 'touchEnd', [])
  await sleep(60)
}

/**
 * 在底部抽屉把手中心按住并向下拖 `dy` 像素后松手。
 *
 * 必须走 CDP 真实鼠标事件：合成 `PointerEvent` + `setPointerCapture` 会抛
 * `InvalidPointerId`，只有 trusted 事件能驱动把手拖拽与吸附。
 */
async function dragSheetDown(cdp, dy, steps = 6) {
  const start = await ev(
    cdp,
    `(function(){
      var el = document.querySelector('[data-sheet-handle]');
      if (el === null) return null;
      var b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    })()`,
  )
  if (start === null) return { dragged: false }
  const x = Math.round(start.x)
  const y0 = Math.round(start.y)
  await pressAt(cdp, x, y0)
  await sleep(30)
  for (let i = 1; i <= steps; i += 1) {
    await moveTo(cdp, x, Math.round(y0 + (dy * i) / steps))
    await sleep(25)
  }
  await releaseAt(cdp, x, Math.round(y0 + dy))
  // 等 200ms 吸附动画 / 关闭后的卸载
  await sleep(300)
  return { dragged: true, x, y0 }
}

/**
 * 按住高度分割线中心拖动 `dy` 像素后松手。
 *
 * 同样必须走 CDP 真实鼠标事件（分割线也调了 `setPointerCapture`）。
 * 目标点会被夹进视口内：CDP 对视口外坐标不可靠，猛拖到边界需要调用多次，
 * 每次都从分割线的新位置重新起按，位移会自然累加。
 */
async function dragSplitter(cdp, dy, steps = 6) {
  const start = await ev(
    cdp,
    `(function(){
      var el = document.querySelector('[data-column-splitter]');
      if (el === null) return null;
      var b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    })()`,
  )
  if (start === null) return { dragged: false }
  const innerHeight = await ev(cdp, 'window.innerHeight')
  const x = Math.round(start.x)
  const y0 = Math.round(start.y)
  const yEnd = Math.min(innerHeight - 2, Math.max(2, Math.round(y0 + dy)))
  await pressAt(cdp, x, y0)
  await sleep(30)
  for (let i = 1; i <= steps; i += 1) {
    await moveTo(cdp, x, Math.round(y0 + ((yEnd - y0) * i) / steps))
    await sleep(25)
  }
  await releaseAt(cdp, x, yEnd)
  await sleep(150)
  return { dragged: true, x, y0, yEnd }
}

/** 相邻去重后的采样序列（只看落在 [lo, hi] 的值），用于数"中间值个数"。 */
function distinctValues(samples, lo, hi) {
  const out = []
  for (const s of samples) {
    const v = s.s
    if (v < lo || v > hi) continue
    if (out.length === 0 || Math.abs(out[out.length - 1] - v) > 0.5) out.push(v)
  }
  return out
}

async function viewStart(cdp) {
  return ev(cdp, '__lrc.viewStartMs()')
}

/** 视口几何（pixelsPerMs / viewportWidthPx / durationMs），用于运行时现算期望值。 */
async function viewGeom(cdp) {
  const info = await ev(cdp, '__lrc.viewInfo()')
  return info
}

/** 选一个当前可见的歌词块，返回其命中点。 */
async function pickBlockPoint(cdp) {
  const ids = await ev(cdp, '__lrc.ids()')
  for (const id of ids) {
    const p = await ev(cdp, `__lrc.point(${J(id)})`)
    if (!p) continue
    const hit = await ev(cdp, `__lrc.elementAt(${Math.round(p.x)}, ${Math.round(p.y)})`)
    if (hit === id) return { id, x: Math.round(p.x), y: Math.round(p.y) }
  }
  throw new Error('no clickable block')
}

/** 时间轴条内的一个可命中点（ruler 中点，兜底 hint 宿主中点），供滚轮定位。 */
async function stripPoint(cdp) {
  const r = (await ev(cdp, '__lrc.rulerRect()')) || (await ev(cdp, '__lrc.hintHostRect()'))
  if (!r || !(r.width > 0)) throw new Error('no strip point')
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
}

/* -------------------------------- tests ------------------------------- */
async function testA(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  // 本用例验「拖动即落盘」的旧路径：关掉重大改变确认，避免卡在弹窗（确认框有独立用例 Y/Z/AA）
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: false })')
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'A.setup 选中 [l0,l1]，锚点=l1', eq(setup.lineIds, [l0, l1]) && setup.anchorLineId === l1, J(setup))
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  const after = await readState(cdp, ids)
  const last = await ev(cdp, '__lrc.last()')
  const off = last.delta.offsetMs
  assert(checks, 'A.新增恰好一条日志', after.n === before.n + 1, `${before.n} -> ${after.n}`)
  assert(checks, 'A.kind=selection-offset', last.kind === 'selection-offset', last.kind)
  assert(checks, 'A.scope=参与集{l0,l1}', eq(last.scope.lineIds.slice().sort(), [l0, l1].sort()), J(last.scope.lineIds))
  const d0 = after.times.l0[0] - before.times.l0[0]
  const d1 = after.times.l1[0] - before.times.l1[0]
  assert(checks, 'A.整组等量位移', d0 === off && d1 === off, `Δl0=${d0} Δl1=${d1} offsetMs=${off}`)
  assert(checks, 'A.位移量 ≥ 10ms', Math.abs(off) >= 10, String(off))
  assert(checks, 'A.非参与行不动', eq(after.times.l2, before.times.l2) && eq(after.times.l3, before.times.l3), `${J(after.times.l2)} ${J(after.times.l3)}`)
  assert(checks, 'A.[附加] 拖动后选区保持', eq(after.sel.lineIds, before.sel.lineIds), J(after.sel))
}

async function testB(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const p = await ev(cdp, `__lrc.point(${J(l0)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  const before = await readState(cdp, ids)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + Math.round(dx / 2), y0, { buttons: 1, button: 'left' })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(30)
  const mid = await readState(cdp, ids)
  assert(checks, 'B.拖动中日志零新增', mid.n === before.n, `${before.n} -> ${mid.n}`)
  assert(checks, 'B.拖动中行时间戳不变', eq(mid.times.l0, before.times.l0) && eq(mid.times.l1, before.times.l1), `${J(mid.times.l0)} ${J(mid.times.l1)}`)
  assert(checks, 'B.拖动中 document.version 不变', mid.version === before.version, `${before.version} -> ${mid.version}`)
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
}

async function testC(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const p = await ev(cdp, `__lrc.point(${J(l0)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(30)
  const s0 = await ev(cdp, `__lrc.style(${J(l0)})`)
  const s1 = await ev(cdp, `__lrc.style(${J(l1)})`)
  const okTransform = (s) => typeof s.transform === 'string' && s.transform.indexOf('translate3d') === 0
  assert(checks, 'C.l0 命令式 transform 生效', okTransform(s0), J(s0))
  assert(checks, 'C.l1 命令式 transform 生效', okTransform(s1), J(s1))
  assert(checks, 'C.l0 层级抬升 zIndex=10', s0.zIndex === '10', J(s0))
  assert(checks, 'C.l0 光标 grabbing', s0.cursor === 'grabbing', J(s0))
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
}

async function testD(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  // 关确认框：本用例验「松手即清理命令式样式」，需走拖动即落盘的旧路径
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: false })')
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  await dragBlock(cdp, l0, dx)
  const s0 = await ev(cdp, `__lrc.style(${J(l0)})`)
  const s1 = await ev(cdp, `__lrc.style(${J(l1)})`)
  const clean = (s) => s.transform === '' && s.zIndex === '' && s.cursor === ''
  assert(checks, 'D.l0 松手后命令式样式清理', clean(s0), J(s0))
  assert(checks, 'D.l1 松手后命令式样式清理', clean(s1), J(s1))
}

async function testE(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  await clickBlock(cdp, l0)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  const after = await readState(cdp, ids)
  const last = await ev(cdp, '__lrc.last()')
  assert(checks, 'E.单块已打轴拖动 → 一条 manual-nudge', last.kind === 'manual-nudge', last.kind)
  assert(checks, 'E.scope=[l0]', eq(last.scope.lineIds, [l0]), J(last.scope.lineIds))
  assert(checks, 'E.日志+1', after.n === before.n + 1, `${before.n} -> ${after.n}`)
  assert(checks, 'E.l0 位移 = offsetMs', after.times.l0[0] - before.times.l0[0] === last.delta.offsetMs, `Δ=${after.times.l0[0] - before.times.l0[0]} off=${last.delta.offsetMs}`)
  assert(checks, 'E.l1 未动', eq(after.times.l1, before.times.l1), J(after.times.l1))
}

async function testF(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const u = await ev(cdp, `__lrc.addBlank('未打轴F')`)
  await sleep(80)
  await clickBlock(cdp, u)
  const selBefore = await ev(cdp, '__lrc.sel()')
  assert(checks, 'F.setup 选中未打轴行', eq(selBefore.lineIds, [u]), J(selBefore))
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const n0 = await ev(cdp, '__lrc.logLen()')
  const before = await ev(cdp, `__lrc.times(${J(u)})`)
  await dragBlock(cdp, u, dx)
  const after = await ev(cdp, `__lrc.times(${J(u)})`)
  const last = await ev(cdp, '__lrc.last()')
  const n1 = await ev(cdp, '__lrc.logLen()')
  assert(checks, 'F.单块未打轴拖动 → 一条 manual-timestamp', last.kind === 'manual-timestamp', last.kind)
  assert(checks, 'F.scope=[u]', eq(last.scope.lineIds, [u]), J(last.scope.lineIds))
  assert(checks, 'F.日志+1', n1 === n0 + 1, `${n0} -> ${n1}`)
  assert(checks, 'F.未打轴 → 已打轴（1 个时间戳）', before.length === 0 && after.length === 1, `${J(before)} -> ${J(after)}`)
  assert(checks, 'F.落点 ≥ 10ms', after[0] >= 10, J(after))
}

async function testG(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2] = ids
  const sel0 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'G.setup 初始无选中', sel0.lineIds.length === 0, J(sel0))
  const n0 = await ev(cdp, '__lrc.logLen()')
  const p = await ev(cdp, `__lrc.point(${J(l2)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + 2, y0, { buttons: 1, button: 'left' })
  await sleep(20)
  await mouse(cdp, 'mouseReleased', x0 + 2, y0, { buttons: 0 })
  await sleep(50)
  const sel = await ev(cdp, '__lrc.sel()')
  const n1 = await ev(cdp, '__lrc.logLen()')
  const st = await ev(cdp, `__lrc.style(${J(l2)})`)
  assert(checks, 'G.阈值内 → 普通单选 l2', eq(sel.lineIds, [l2]) && sel.activeLineId === l2, J(sel))
  assert(checks, 'G.零日志（零.3）', n1 === n0, `${n0} -> ${n1}`)
  assert(checks, 'G.未留下命令式样式', st.transform === '' && st.zIndex === '', J(st))
  assert(checks, 'G.l0/l1 未被选中', !sel.lineIds.includes(l0) && !sel.lineIds.includes(l1), J(sel.lineIds))
}

async function testH(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  await clickBlock(cdp, l0)
  const s1 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'H.点击 l0 → [l0]', eq(s1.lineIds, [l0]) && s1.activeLineId === l0, J(s1))
  await clickBlock(cdp, l1, MOD.ctrl)
  const s2 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'H.Ctrl 加选 l1 → [l0,l1]', eq(s2.lineIds, [l0, l1]) && s2.activeLineId === l1, J(s2))
  await clickBlock(cdp, l1, MOD.ctrl)
  const s3 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'H.Ctrl 再点 l1 → 减选 [l0]', eq(s3.lineIds, [l0]), J(s3))
}

async function testI(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2] = ids
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l2, MOD.shift)
  const sel = await ev(cdp, '__lrc.sel()')
  assert(checks, 'I.Shift 范围选 l0..l2 = [l0,l1,l2]', eq(sel.lineIds, [l0, l1, l2]), J(sel))
  assert(checks, 'I.activeLineId=l2（目标本身是同类型成员）', sel.activeLineId === l2, J(sel))
  assert(checks, 'I.锚点不变 = l0', sel.anchorLineId === l0, J(sel))
}

async function testJ(cdp, checks) {
  const u1 = await ev(cdp, `__lrc.addBlank('未打轴J1')`)
  await sleep(40)
  const u2 = await ev(cdp, `__lrc.addBlank('未打轴J2')`)
  await sleep(80)
  await clickBlock(cdp, u1)
  await clickBlock(cdp, u2, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'J.setup 未打轴多选 [u1,u2]', eq(setup.lineIds, [u1, u2]), J(setup))

  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const p = await ev(cdp, `__lrc.point(${J(u1)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  const n0 = await ev(cdp, '__lrc.logLen()')

  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  const stDown = await ev(cdp, `__lrc.style(${J(u1)})`)
  assert(checks, 'J.按下 → 光标 not-allowed', stDown.cursor === 'not-allowed', J(stDown))

  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(30)
  const stMove = await ev(cdp, `__lrc.style(${J(u1)})`)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const selMove = await ev(cdp, '__lrc.sel()')
  assert(checks, 'J.越阈值拖动 → 不位移（无 transform）', stMove.transform === '', J(stMove))
  assert(checks, 'J.拖动中零日志', n1 === n0, `${n0} -> ${n1}`)
  assert(checks, 'J.拖动中选区不变', eq(selMove.lineIds, [u1, u2]), J(selMove))

  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
  const selAfter = await ev(cdp, '__lrc.sel()')
  const n2 = await ev(cdp, '__lrc.logLen()')
  const stAfter = await ev(cdp, `__lrc.style(${J(u1)})`)
  assert(checks, 'J.松手 → 零日志、选区不变', n2 === n0 && eq(selAfter.lineIds, [u1, u2]), `${n0} -> ${n2} ${J(selAfter)}`)
  assert(checks, 'J.松手 → not-allowed 光标清理', stAfter.cursor === '', J(stAfter))
}

async function testK(cdp, checks) {
  const u1 = await ev(cdp, `__lrc.addBlank('未打轴K1')`)
  await sleep(40)
  const u2 = await ev(cdp, `__lrc.addBlank('未打轴K2')`)
  await sleep(80)
  await clickBlock(cdp, u1)
  await clickBlock(cdp, u2, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'K.setup 未打轴多选 [u1,u2]', eq(setup.lineIds, [u1, u2]), J(setup))

  const n0 = await ev(cdp, '__lrc.logLen()')
  const p = await ev(cdp, `__lrc.point(${J(u1)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + 2, y0, { buttons: 1, button: 'left' })
  await sleep(20)
  await mouse(cdp, 'mouseReleased', x0 + 2, y0, { buttons: 0 })
  await sleep(50)
  const sel = await ev(cdp, '__lrc.sel()')
  const n1 = await ev(cdp, '__lrc.logLen()')
  assert(checks, 'K.blocked 未越阈值 → 当普通点击（选区归为被按行）', eq(sel.lineIds, [u1]) && sel.activeLineId === u1, J(sel))
  assert(checks, 'K.零日志', n1 === n0, `${n0} -> ${n1}`)
}

async function testL(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, , l3] = ids
  await clickBlock(cdp, l0)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const before = await readState(cdp, ids)

  const p = await ev(cdp, `__lrc.point(${J(l3)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  const selDown = await ev(cdp, '__lrc.sel()')
  assert(checks, 'L.按下未选中块 → 先归为单选 [l3]', eq(selDown.lineIds, [l3]), J(selDown))
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(30)
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)

  const after = await readState(cdp, ids)
  const last = await ev(cdp, '__lrc.last()')
  assert(checks, 'L.拖动只动 l3（scope=[l3]）', last.kind === 'manual-nudge' && eq(last.scope.lineIds, [l3]), `${last.kind} ${J(last.scope.lineIds)}`)
  assert(checks, 'L.l3 已移动', after.times.l3[0] !== before.times.l3[0], `${J(before.times.l3)} -> ${J(after.times.l3)}`)
  assert(checks, 'L.l0 未动（原选中被归位）', eq(after.times.l0, before.times.l0), `${J(before.times.l0)} -> ${J(after.times.l0)}`)
  assert(checks, 'L.l1 未动', eq(after.times.l1, before.times.l1), `${J(before.times.l1)} -> ${J(after.times.l1)}`)
}

async function testM(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2] = ids
  // 多选
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const before = await readState(cdp, ids)
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const mid = await readState(cdp, ids)
  const lastMulti = await ev(cdp, '__lrc.last()')
  assert(checks, 'M.多选方向键 → 一条 selection-offset', lastMulti.kind === 'selection-offset' && mid.n === before.n + 1, `${lastMulti.kind} ${before.n} -> ${mid.n}`)
  assert(checks, 'M.多选步长 = +10ms', lastMulti.delta.offsetMs === 10, String(lastMulti.delta.offsetMs))
  assert(checks, 'M.整组 +10ms', mid.times.l0[0] - before.times.l0[0] === 10 && mid.times.l1[0] - before.times.l1[0] === 10, `${mid.times.l0[0] - before.times.l0[0]} ${mid.times.l1[0] - before.times.l1[0]}`)
  assert(checks, 'M.非选中 l2 不动', eq(mid.times.l2, before.times.l2), J(mid.times.l2))

  // 单选
  await clickBlock(cdp, l2)
  const before1 = await readState(cdp, ids)
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const after1 = await readState(cdp, ids)
  const lastSingle = await ev(cdp, '__lrc.last()')
  assert(checks, 'M.单选方向键 → 一条 manual-nudge', lastSingle.kind === 'manual-nudge' && after1.n === before1.n + 1, `${lastSingle.kind} ${before1.n} -> ${after1.n}`)
  assert(checks, 'M.单选步长 = +10ms', after1.times.l2[0] - before1.times.l2[0] === 10, `${before1.times.l2[0]} -> ${after1.times.l2[0]}`)
}

/* -------------------- 第二批 N~S：去类型化 / 入口拒绝 / 多选删除 -------------------- */

// N. 选择层去类型化：Ctrl toggle 异类、Shift 范围跨类型全纳入
async function testN(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [, , , l3] = ids
  const u1 = await ev(cdp, `__lrc.addBlank('未打轴N1')`)
  await sleep(40)
  const u2 = await ev(cdp, `__lrc.addBlank('未打轴N2')`)
  await sleep(80)

  // N1: Ctrl+点击异类（已打轴 l0 + 未打轴 u1）→ 正常加选
  await clickBlock(cdp, ids[0])
  await clickBlock(cdp, u1, MOD.ctrl)
  const s1 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'N.异类 Ctrl 加选 → [l0,u1]', eq(s1.lineIds, [ids[0], u1]) && s1.activeLineId === u1, J(s1))

  // N2: Ctrl 再点已打轴成员 → 正常减选
  await clickBlock(cdp, ids[0], MOD.ctrl)
  const s2 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'N.异类 Ctrl 减选 → [u1]', eq(s2.lineIds, [u1]), J(s2))

  // N3: Shift 范围跨类型全纳入（anchor=l3 → target=u2 → [l3,u1,u2]）
  await ev(cdp, '__lrc.clearSel()')
  await clickBlock(cdp, l3)
  await clickBlock(cdp, u2, MOD.shift)
  const s3 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'N.Shift 范围跨类型全纳入 → [l3,u1,u2]', eq(s3.lineIds, [l3, u1, u2]), J(s3))
  assert(checks, 'N.Shift 范围 active=目标 u2', s3.activeLineId === u2, J(s3))
  assert(checks, 'N.Shift 范围 anchor=l3 不变', s3.anchorLineId === l3, J(s3))
}

// O. 拖动入口集合级判定：混合→not-allowed；纯已打轴→整组
async function testO(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  const u = await ev(cdp, `__lrc.addBlank('未打轴O')`)
  await sleep(80)
  // O2 验「纯已打轴多选 → 拖动即落盘」的旧路径：关确认框（确认框流程另见 Y/Z/AA）
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: false })')

  // O1: 混合集合 [l0,u] → blocked
  await clickBlock(cdp, l0)
  await clickBlock(cdp, u, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'O.setup 混合集合 [l0,u]', eq(setup.lineIds, [l0, u]), J(setup))

  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const p = await ev(cdp, `__lrc.point(${J(l0)})`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  const n0 = await ev(cdp, '__lrc.logLen()')
  const t0 = await ev(cdp, `__lrc.times(${J(l0)})`)

  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  const stDown = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'O.混合集合按下 → not-allowed', stDown.cursor === 'not-allowed', J(stDown))
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(30)
  const stMove = await ev(cdp, `__lrc.style(${J(l0)})`)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const selMove = await ev(cdp, '__lrc.sel()')
  assert(checks, 'O.混合集合越阈值 → 不位移', stMove.transform === '', J(stMove))
  assert(checks, 'O.混合集合拖动中零日志', n1 === n0, `${n0} -> ${n1}`)
  assert(checks, 'O.混合集合拖动中选区不变', eq(selMove.lineIds, [l0, u]), J(selMove))
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
  const n2 = await ev(cdp, '__lrc.logLen()')
  const t1 = await ev(cdp, `__lrc.times(${J(l0)})`)
  const selAfter = await ev(cdp, '__lrc.sel()')
  assert(checks, 'O.混合集合松手 → 零日志、零位移、选区不变', n2 === n0 && eq(t1, t0) && eq(selAfter.lineIds, [l0, u]), `${n0} -> ${n2} ${J(t1)} ${J(selAfter)}`)

  // O2: 纯已打轴多选 [l0,l1,l2] → multi（整组）
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  await clickBlock(cdp, l2, MOD.ctrl)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  const after = await readState(cdp, ids)
  const last = await ev(cdp, '__lrc.last()')
  assert(checks, 'O.已打轴多选拖动 → 一条 selection-offset', last.kind === 'selection-offset' && after.n === before.n + 1, `${last.kind} ${before.n} -> ${after.n}`)
  assert(checks, 'O.scope=[l0,l1,l2]', eq(last.scope.lineIds.slice().sort(), [l0, l1, l2].sort()), J(last.scope.lineIds))
  const d0 = after.times.l0[0] - before.times.l0[0]
  const d1 = after.times.l1[0] - before.times.l1[0]
  const d2 = after.times.l2[0] - before.times.l2[0]
  assert(checks, 'O.整组等量位移 = offsetMs', d0 === last.delta.offsetMs && d1 === last.delta.offsetMs && d2 === last.delta.offsetMs, `${d0} ${d1} ${d2} off=${last.delta.offsetMs}`)
  assert(checks, 'O.非参与 l3 不动', eq(after.times.l3, before.times.l3), J(after.times.l3))
}

// P. 微调入口判定：混合拒绝；纯已打轴整组；单选未打轴/无选中静默
async function testP(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  const u = await ev(cdp, `__lrc.addBlank('未打轴P')`)
  await sleep(80)

  // P1: 混合集合 [l0,u] → 静默拒绝
  await clickBlock(cdp, l0)
  await clickBlock(cdp, u, MOD.ctrl)
  await ev(cdp, '__lrc.blur()')
  const p0 = await readState(cdp, ids)
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const p1 = await readState(cdp, ids)
  const selP1 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'P.混合集合微调 → 零日志', p1.n === p0.n, `${p0.n} -> ${p1.n}`)
  assert(checks, 'P.混合集合微调 → 零位移', eq(p1.times.l0, p0.times.l0), `${J(p0.times.l0)} -> ${J(p1.times.l0)}`)
  assert(checks, 'P.混合集合微调 → 选区不变', eq(selP1.lineIds, [l0, u]), J(selP1))

  // P2: 纯已打轴 ≥2 → 一条 selection-offset +10ms
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  await ev(cdp, '__lrc.blur()')
  const q0 = await readState(cdp, ids)
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const q1 = await readState(cdp, ids)
  const last2 = await ev(cdp, '__lrc.last()')
  assert(checks, 'P.已打轴多选微调 → selection-offset +10ms', last2.kind === 'selection-offset' && last2.delta.offsetMs === 10 && q1.n === q0.n + 1, `${last2.kind} ${last2.delta.offsetMs} ${q0.n} -> ${q1.n}`)

  // P3: 单选未打轴 → 静默（不落脏日志）
  await clickBlock(cdp, u)
  await ev(cdp, '__lrc.blur()')
  const r0 = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const r1 = await ev(cdp, '__lrc.logLen()')
  const ut = await ev(cdp, `__lrc.times(${J(u)})`)
  assert(checks, 'P.单选未打轴微调 → 零日志', r1 === r0, `${r0} -> ${r1}`)
  assert(checks, 'P.未打轴仍无时间戳', ut.length === 0, J(ut))

  // P4: 无选中 → 静默
  await ev(cdp, '__lrc.clearSel()')
  await ev(cdp, '__lrc.blur()')
  const s0 = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  const s1 = await ev(cdp, '__lrc.logLen()')
  assert(checks, 'P.无选中微调 → 零日志', s1 === s0, `${s0} -> ${s1}`)
}

// Q. 多选删除：一条日志 / 一次撤销 / Backspace 别名
async function testQ(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  const u = await ev(cdp, `__lrc.addBlank('未打轴Q')`)
  await sleep(80)

  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  await clickBlock(cdp, u, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'Q.setup 选中 [l0,l1,u]', eq(setup.lineIds, [l0, l1, u]), J(setup))

  const visibleBefore = await ev(cdp, '__lrc.visibleIds()')
  const timesL0Before = await ev(cdp, `__lrc.times(${J(l0)})`)
  const n0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const last = await ev(cdp, '__lrc.last()')
  const visibleAfter = await ev(cdp, '__lrc.visibleIds()')
  const selAfter = await ev(cdp, '__lrc.sel()')

  assert(checks, 'Q.删除恰好一条日志', n1 === n0 + 1, `${n0} -> ${n1}`)
  assert(checks, 'Q.kind=remove-line', last.kind === 'remove-line', last.kind)
  assert(checks, 'Q.scope 含 3 行', eq(last.scope.lineIds.slice().sort(), [l0, l1, u].sort()), J(last.scope.lineIds))
  assert(checks, 'Q.三行移出可见集', !visibleAfter.includes(l0) && !visibleAfter.includes(l1) && !visibleAfter.includes(u), `${J(visibleBefore)} -> ${J(visibleAfter)}`)
  assert(checks, 'Q.保留 l2/l3', visibleAfter.includes(l2) && visibleAfter.includes(l3), J(visibleAfter))
  assert(checks, 'Q.移除集含未打轴行（类型无关）', visibleBefore.includes(u) && !visibleAfter.includes(u), `${J(visibleBefore)} -> ${J(visibleAfter)}`)
  assert(checks, 'Q.选区全清（anchor 亦在删除集）', selAfter.lineIds.length === 0 && selAfter.activeLineId === null && selAfter.anchorLineId === null, J(selAfter))

  // 一次撤销整组复原（undo 只改状态，不减日志长度）
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(40)
  const visibleUndo = await ev(cdp, '__lrc.visibleIds()')
  const timesL0Undo = await ev(cdp, `__lrc.times(${J(l0)})`)
  const lastUndo = await ev(cdp, '__lrc.last()')
  assert(checks, 'Q.一次撤销 → 三行复原', visibleUndo.includes(l0) && visibleUndo.includes(l1) && visibleUndo.includes(u), J(visibleUndo))
  assert(checks, 'Q.撤销 → l0 时间戳复原', eq(timesL0Undo, timesL0Before), `${J(timesL0Before)} -> ${J(timesL0Undo)}`)
  assert(checks, 'Q.撤销 → remove-line 记录置 undone', lastUndo.kind === 'remove-line' && lastUndo.status === 'undone', `${lastUndo.kind} ${lastUndo.status}`)

  // Backspace 别名（在撤销复原的状态上）
  await clickBlock(cdp, l2)
  await clickBlock(cdp, l3, MOD.ctrl)
  const b0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Backspace', 'Backspace', 8)
  const b1 = await ev(cdp, '__lrc.logLen()')
  const lastB = await ev(cdp, '__lrc.last()')
  assert(checks, 'Q.Backspace → 一条 remove-line', lastB.kind === 'remove-line' && b1 === b0 + 1, `${lastB.kind} ${b0} -> ${b1}`)
  assert(checks, 'Q.Backspace scope=[l2,l3]', eq(lastB.scope.lineIds.slice().sort(), [l2, l3].sort()), J(lastB.scope.lineIds))
}

// R. 输入框优先：真实 ⋮ 弹窗聚焦输入框 / 注入 textarea，Delete 均不生效
async function testR(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids

  // R1: 真实弹窗路径
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const btnCount = await ev(cdp, '__lrc.openSheet(0)')
  await sleep(200)
  const dlg = await ev(cdp, '__lrc.dialogOpen()')
  assert(checks, 'R.点击 ⋮ → 弹出 role=dialog', dlg === true, `panelButtons=${J(btnCount)} dialogOpen=${J(dlg)}`)
  const focused = await ev(cdp, '__lrc.focusDialogField()')
  assert(checks, 'R.聚焦弹窗文本输入框', focused === true, J(focused))
  const v0 = await ev(cdp, '__lrc.visibleIds()')
  const n0 = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  await keyPress(cdp, 'Backspace', 'Backspace', 8)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const v1 = await ev(cdp, '__lrc.visibleIds()')
  const selR = await ev(cdp, '__lrc.sel()')
  assert(checks, 'R.弹窗内 Delete/Backspace → 零日志', n1 === n0, `${n0} -> ${n1}`)
  assert(checks, 'R.弹窗内 → 无行被删', eq(v1, v0), `${J(v0)} -> ${J(v1)}`)
  assert(checks, 'R.弹窗内 → 选区不变', eq(selR.lineIds, [l0, l1]), J(selR))
  await ev(cdp, '__lrc.closeDialog()')
  await sleep(150)
  const closed = await ev(cdp, '__lrc.dialogOpen()')
  assert(checks, 'R.关闭弹窗', closed === false, J(closed))

  // R2: 注入聚焦 textarea（无弹窗）隔离验证「输入控件优先」
  await ev(cdp, '__lrc.clearSel()')
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const probeOk = await ev(cdp, '__lrc.injectProbe()')
  assert(checks, 'R.注入聚焦 textarea（无弹窗）', probeOk === true, `active=${J(await ev(cdp, '__lrc.activeTag()'))}`)
  const p0 = await ev(cdp, '__lrc.logLen()')
  const pv0 = await ev(cdp, '__lrc.visibleIds()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  const p1 = await ev(cdp, '__lrc.logLen()')
  const pv1 = await ev(cdp, '__lrc.visibleIds()')
  const selP = await ev(cdp, '__lrc.sel()')
  assert(checks, 'R.textarea 聚焦 Delete → 零日志', p1 === p0, `${p0} -> ${p1}`)
  assert(checks, 'R.textarea 聚焦 → 无行被删、选区不变', eq(pv1, pv0) && eq(selP.lineIds, [l0, l1]), `${J(pv1)} ${J(selP)}`)
  await ev(cdp, '__lrc.dropProbe()')
}

// S. 多选删除落点：Delete/Backspace 直接落「无选中」（三字段全清），不挑最近剩余行
async function testS(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2] = ids

  // S1: 多选 + anchor 在删除集 → 三条引用全清
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const setup1 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'S1.setup [l0,l1] anchor=l1', eq(setup1.lineIds, [l0, l1]) && setup1.anchorLineId === l1, J(setup1))
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  const after1 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'S1.全删 → {lineIds:[],active:null,anchor:null}', after1.lineIds.length === 0 && after1.activeLineId === null && after1.anchorLineId === null, J(after1))

  // 复原 S1 的删除，让后续用例仍有足够可见行可选
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(40)

  // S2: anchor 经 Ctrl-toggle 移出选中集（仍可见）→ 多选删除后 anchor 同样清空（不再保留）
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  await clickBlock(cdp, l2, MOD.ctrl)
  await clickBlock(cdp, l2, MOD.ctrl) // 减选 l2 → lineIds=[l0,l1]，anchor 重设为 l2（可见、不在选中集）
  const setup2 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'S2.setup lineIds=[l0,l1] anchor=l2', eq(setup2.lineIds, [l0, l1]) && setup2.anchorLineId === l2, J(setup2))
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  const after2 = await ev(cdp, '__lrc.sel()')
  const vis2 = await ev(cdp, '__lrc.visibleIds()')
  assert(checks, 'S2.多选删除 → lineIds 清空、active=null', after2.lineIds.length === 0 && after2.activeLineId === null, J(after2))
  assert(checks, 'S2.anchor 也清空 =null（不挑最近剩余、不保留）', after2.anchorLineId === null, `${J(after2)} visible=${J(vis2)}`)

  // S3: 单行选区 Delete → 落点与多选删除一致（直接无选中）
  await clickBlock(cdp, l2)
  const setup3 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'S3.setup 单行选区 [l2]', eq(setup3.lineIds, [l2]), J(setup3))
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  const after3 = await ev(cdp, '__lrc.sel()')
  const vis3 = await ev(cdp, '__lrc.visibleIds()')
  assert(checks, 'S3.单行删除 → {lineIds:[],active:null,anchor:null}（与多选一致）', after3.lineIds.length === 0 && after3.activeLineId === null && after3.anchorLineId === null, J(after3))
  assert(checks, 'S3.单行删除：l2 移出可见集', !vis3.includes(l2), `${J(vis3)}`)
}

// T. 多选上下文 + 单行按钮删除：集合逐次收缩、无幽灵引用
// 守第一批已修的「删行同步集合」不变量（走单行 removeLine）。
// 落点与 Delete 路径（removeLines → 直接无选中）**不同**：这里是 removeLine 的
// 「active 落最近剩余、anchor 未被删则保留」，两条路径不得合并断言。
async function testT(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  const u = await ev(cdp, `__lrc.addBlank('T未打轴')`)
  await sleep(80)

  // ---- T1：active 非 B（active=C=u），删 B=l1 → B 出集合、active 保持不变 ----
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  await clickBlock(cdp, u, MOD.ctrl)
  const setup1 = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'T1.setup 选中 [A=l0,B=l1,C=u]（含未打轴）且 active=C(u)',
    eq(setup1.lineIds, [l0, l1, u]) && setup1.activeLineId === u,
    J(setup1),
  )

  const vis0 = await ev(cdp, '__lrc.visibleIds()')
  const idxL1 = vis0.indexOf(l1)
  const n0 = await ev(cdp, '__lrc.logLen()')
  const path1 = await deleteRow(cdp, idxL1)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const last1 = await ev(cdp, '__lrc.last()')
  const vis1 = await ev(cdp, '__lrc.visibleIds()')
  const sel1 = await ev(cdp, '__lrc.sel()')

  assert(checks, 'T1.删除恰好一条 remove-line', n1 === n0 + 1 && last1.kind === 'remove-line', `path=${path1} ${n0} -> ${n1} kind=${last1.kind}`)
  assert(checks, 'T1.scope.lineIds 只含 B(l1)', eq(last1.scope.lineIds, [l1]), J(last1.scope.lineIds))
  assert(checks, 'T1.B(l1) 被删（移出可见集）', !vis1.includes(l1), `${J(vis0)} -> ${J(vis1)}`)
  assert(checks, 'T1.selection.lineIds=[A,C]（B 不留残影）', eq(sel1.lineIds.slice().sort(), [l0, u].sort()), J(sel1.lineIds))
  assert(checks, 'T1.active 非 B → 保持不变 = C(u)', sel1.activeLineId === u, J(sel1))

  // 复原 T1 的删除（供 T2 复用 l1 可见）
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(40)
  const visRestored = await ev(cdp, '__lrc.visibleIds()')
  assert(checks, 'T1.撤销复原 B(l1)', visRestored.includes(l1), J(visRestored))

  // ---- T2：active 为 B（active=l1），连续删 C=u、再删 B=l1 → 集合逐次收缩、无残留已删 id ----
  await clickBlock(cdp, l0)
  await clickBlock(cdp, u, MOD.ctrl)
  await clickBlock(cdp, l1, MOD.ctrl)
  const setup2 = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'T2.setup 选中 [A=l0,C=u,B=l1] 且 active=B(l1)',
    eq(setup2.lineIds, [l0, u, l1]) && setup2.activeLineId === l1,
    J(setup2),
  )

  const vis2a = await ev(cdp, '__lrc.visibleIds()')
  const idxU = vis2a.indexOf(u)
  const path2 = await deleteRow(cdp, idxU)
  const vis2b = await ev(cdp, '__lrc.visibleIds()')
  const sel2b = await ev(cdp, '__lrc.sel()')
  assert(checks, 'T2.先删 C(u)：集合收缩为 [A,B]', eq(sel2b.lineIds.slice().sort(), [l0, l1].sort()), `path=${path2} ${J(sel2b.lineIds)}`)
  assert(checks, 'T2.先删 C(u)：无 u 残留、active=B(l1) 不变', !sel2b.lineIds.includes(u) && sel2b.activeLineId === l1, J(sel2b))
  assert(checks, 'T2.C(u) 移出可见集', !vis2b.includes(u), `${J(vis2a)} -> ${J(vis2b)}`)

  const idxL1b = vis2b.indexOf(l1)
  const n2 = await ev(cdp, '__lrc.logLen()')
  const path3 = await deleteRow(cdp, idxL1b)
  const n3 = await ev(cdp, '__lrc.logLen()')
  const last3 = await ev(cdp, '__lrc.last()')
  const vis2c = await ev(cdp, '__lrc.visibleIds()')
  const sel2c = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'T2.再删 B(l1)：恰好一条 remove-line、scope 只含 l1',
    n3 === n2 + 1 && last3.kind === 'remove-line' && eq(last3.scope.lineIds, [l1]),
    `path=${path3} ${n2} -> ${n3} kind=${last3.kind} scope=${J(last3.scope.lineIds)}`,
  )
  assert(checks, 'T2.再删 B(l1)：集合收缩为 [A=l0]', eq(sel2c.lineIds, [l0]), J(sel2c))
  assert(checks, 'T2.无残留已删 id（u/l1 均不在集合）', !sel2c.lineIds.includes(u) && !sel2c.lineIds.includes(l1), J(sel2c))
  assert(checks, 'T2.active 为 B → 落到相邻剩余可见行 = A(l0)', sel2c.activeLineId === l0, `${J(sel2c)} visible=${J(vis2c)}`)
  assert(
    checks,
    'T2.visible 仅剩 l0/l2/l3（u、l1 已删）',
    vis2c.includes(l0) && vis2c.includes(l2) && vis2c.includes(l3) && !vis2c.includes(u) && !vis2c.includes(l1),
    J(vis2c),
  )
}

/* ------------- 第三批 U~X：导出链（buildExportText）与设置持久化 ------------- */

/** 去掉空行后的导出文本行。 */
function exportRows(text) {
  return text.split(/\r?\n/).filter((s) => s.trim() !== '')
}

/** 去掉行首 [..] 行级标签与全部 <..> 字级标签，仅留文本（用于按文本匹配行）。 */
function stripTags(row) {
  return row.replace(/^(\[[^\]]*\])+/, '').replace(/<[^>]+>/g, '')
}

/** 三位小数 mm:ss.mmm（与 formatTimestamp(ms, 1) 同口径）。 */
function fmt3(ms) {
  const total = Math.round(ms)
  const p = (n, w) => String(n).padStart(w, '0')
  const m = Math.floor(total / 60000)
  const s = Math.floor((total % 60000) / 1000)
  const frac = total % 1000
  return `${p(m, 2)}:${p(s, 2)}.${p(frac, 3)}`
}

// U. 导出链反映编辑：demo 不再空 + 打轴反映 + 偏移反映（全部走 buildExportText）
async function testU(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids

  // U1: 默认 demo 的行时间全部来自回放（文档本身无行级时间戳）→ 导出必须带时间标签
  const text = await ev(cdp, '__lrc.buildExport(1)')
  const rows = exportRows(text)
  const lyric = rows.slice(1)
  assert(checks, 'U.demo 导出 4 行歌词', lyric.length === 4, J(rows))
  assert(checks, 'U.demo 每行都带 [mm:ss.xxx]（修复前为原文直出）', lyric.every((s) => /^\[\d{2}:\d{2}\.\d{3}\]/.test(s)), J(lyric))
  assert(checks, 'U.demo l0 = 回放值 00:12.120', lyric[0] && lyric[0].startsWith('[00:12.120]'), lyric[0])
  assert(checks, 'U.demo l1 = 回放值 00:16.670（全局+120 + 多选+50，nudge 已撤销）', lyric[1] && lyric[1].startsWith('[00:16.670]'), lyric[1])
  assert(checks, 'U.demo l2 = 回放值 00:21.370', lyric[2] && lyric[2].startsWith('[00:21.370]'), lyric[2])
  assert(checks, 'U.demo l3 = 回放值 00:25.920', lyric[3] && lyric[3].startsWith('[00:25.920]'), lyric[3])

  // U2: 打轴反映 —— 新增未打轴行先原文直出，stampLine 后必须带时间标签
  const u = await ev(cdp, `__lrc.addBlank('打轴反映')`)
  await sleep(60)
  const before = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  // 反向证据：未打轴行不被错误加上时间戳 —— 证明导出链修复无副作用，
  // 非仅正向的"打轴反映"。
  assert(checks, 'U.未打轴新行导出为原文（无时间标签）', before.some((s) => s.trim() === '打轴反映'), J(before))
  await ev(cdp, `__lrc.store.getState().stampLine(${J(u)}, 5000)`)
  await sleep(40)
  const after = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'U.打轴后导出带 [00:05.000]', after.some((s) => s.startsWith('[00:05.000]') && s.indexOf('打轴反映') >= 0), J(after))

  // U3: 偏移反映 —— moveLinesByOffset +1000 后导出值同步
  await ev(cdp, `__lrc.store.getState().moveLinesByOffset([${J(u)}], 1000)`)
  await sleep(40)
  const offsetText = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'U.偏移后导出 = 00:06.000', offsetText.some((s) => s.startsWith('[00:06.000]') && s.indexOf('打轴反映') >= 0), J(offsetText))
}

// V. 精度统一：两位（10）vs 三位（1），行级 / 字级同受控
async function testV(cdp, checks) {
  const three = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  const two = exportRows(await ev(cdp, '__lrc.buildExport(10)'))

  assert(checks, 'V.三位：4 行全为 .xxx', three.slice(1).length === 4 && three.slice(1).every((s) => /^\[\d{2}:\d{2}\.\d{3}\]/.test(s)), J(three))
  assert(checks, 'V.两位：4 行全为 .xx', two.slice(1).length === 4 && two.slice(1).every((s) => /^\[\d{2}:\d{2}\.\d{2}\]/.test(s)), J(two))
  assert(checks, 'V.三位 l0 = [00:12.120]', three[1] && three[1].startsWith('[00:12.120]'), three[1])
  assert(checks, 'V.两位 l0 = [00:12.12]', two[1] && two[1].startsWith('[00:12.12]'), two[1])
  assert(checks, 'V.三位 l1 = [00:16.670]', three[2] && three[2].startsWith('[00:16.670]'), three[2])
  assert(checks, 'V.两位 l1 = [00:16.67]', two[2] && two[2].startsWith('[00:16.67]'), two[2])
  // 字级同样受统一精度控制：首字 12008ms
  assert(checks, 'V.字级三位 <00:12.008>', three[1] && three[1].indexOf('<00:12.008>') >= 0, three[1])
  assert(checks, 'V.字级两位 <00:12.01>', two[1] && two[1].indexOf('<00:12.01>') >= 0, two[1])
}

// W. 删除行不导出；文本编辑仍反映
async function testW(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  const l1text = await ev(cdp, `__lrc.state().document.lines.find(function(l){return l.id===${J(l1)}}).text`)

  await ev(cdp, `__lrc.store.getState().removeLine(${J(l1)})`)
  await sleep(40)
  const afterDel = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'W.删除后导出 3 行', afterDel.slice(1).length === 3, J(afterDel))
  assert(checks, 'W.被删行的文本不出现在导出中', !afterDel.join('\n').includes(l1text), `want-missing=${J(l1text)}`)

  const edited = '改过的第一行'
  // 固化既有行为：editLineText 触发 clearWordTimestamps（src 既有逻辑），
  // 非本轮设计决定；将来若要"只改错别字不动字级"，需回看此处。
  await ev(cdp, `__lrc.store.getState().editLineText(${J(l0)}, { text: ${J(edited)} })`)
  await sleep(40)
  const afterEdit = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'W.文本编辑反映到导出', afterEdit.join('\n').includes(edited), J(afterEdit))
  assert(checks, 'W.编辑后仍保留行级时间标签', afterEdit.some((s) => s.startsWith('[00:12.120]') && s.indexOf(edited) >= 0), J(afterEdit))
}

// X. 设置持久化：默认三位、更新写回 localStorage、非法值白名单回退
async function testX(cdp, checks) {
  await sleep(120)
  const d = await ev(cdp, '__lrc.settings()')
  assert(checks, 'X.默认 timestampPrecisionMs=1（三位）', d.timestampPrecisionMs === 1, J(d))
  const s0 = await ev(cdp, '__lrc.storedSettingsRaw()')
  assert(checks, 'X.默认设置已持久化到 localStorage', typeof s0 === 'string' && s0.indexOf('"timestampPrecisionMs":1') >= 0, String(s0))

  await ev(cdp, '__lrc.updateSettings({ timestampPrecisionMs: 10 })')
  await sleep(150)
  const s1 = await ev(cdp, '__lrc.storedSettingsRaw()')
  assert(checks, 'X.改为两位后写回存储', typeof s1 === 'string' && s1.indexOf('"timestampPrecisionMs":10') >= 0, String(s1))

  const bad = await ev(
    cdp,
    `(function(){ var st = __lrc.settingsStore.getState(); st.hydrate({ timestampPrecisionMs: 7 }); return __lrc.settingsStore.getState().settings.timestampPrecisionMs; })()`,
  )
  assert(checks, 'X.非法精度 7 → 白名单回退 1', bad === 1, String(bad))

  await ev(cdp, '__lrc.updateSettings({ timestampPrecisionMs: 1 })')
  await sleep(80)
}

/* ---------------- 第四批 Y~AB：重大改变确认框 + 拒绝提示 toast ---------------- */

// Y. 确认框：多选拖动先弹框、零落盘；点确认才落一条 selection-offset，行时间戳=落点
async function testY(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: true })')
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'Y.setup 选中 [l0,l1]', eq(setup.lineIds, [l0, l1]), J(setup))

  const l0text = await ev(cdp, `__lrc.state().document.lines.find(function(l){return l.id===${J(l0)}}).text`)
  const l1text = await ev(cdp, `__lrc.state().document.lines.find(function(l){return l.id===${J(l1)}}).text`)

  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)

  // 松手后：弹窗出现、零落盘、块保留临时位移停在落点
  const dlgOpen = await ev(cdp, '__lrc.majorDialogOpen()')
  const dlgText = await ev(cdp, '__lrc.majorDialogText()')
  const lineCount = await ev(cdp, '__lrc.majorDialogLineCount()')
  const deltaText = await ev(cdp, '__lrc.majorDialogDelta()')
  const nAfterDrag = await ev(cdp, '__lrc.logLen()')
  const stHeld = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'Y.松手 → 确认框出现', dlgOpen === true, J(dlgOpen))
  assert(checks, 'Y.松手未落盘（日志长度不变）', nAfterDrag === before.n, `${before.n} -> ${nAfterDrag}`)
  assert(checks, 'Y.弹窗列出受影响 2 行', lineCount === 2, String(lineCount))
  assert(checks, 'Y.弹窗含两行文本（行号+文本）', typeof dlgText === 'string' && dlgText.indexOf(l0text) >= 0 && dlgText.indexOf(l1text) >= 0, J(dlgText))
  assert(checks, 'Y.弹窗含变化量（+整数 ms）', typeof deltaText === 'string' && /^\+\d+ ms$/.test(deltaText), J(deltaText))
  assert(checks, 'Y.弹窗含可撤销性说明', typeof dlgText === 'string' && dlgText.indexOf('selection-offset') >= 0, J(dlgText))
  assert(checks, 'Y.块保留临时 transform（停在落点）', typeof stHeld.transform === 'string' && stHeld.transform.indexOf('translate3d') === 0, J(stHeld))
  assert(checks, 'Y.块层级抬升 zIndex=10', stHeld.zIndex === '10', J(stHeld))
  assert(checks, 'Y.块光标 grabbing', stHeld.cursor === 'grabbing', J(stHeld))

  // 点确认 → 落一条 selection-offset、行时间戳=落点
  const okBtn = await ev(cdp, '__lrc.clickMajorConfirm()')
  await sleep(80)
  const dlgClosed = await ev(cdp, '__lrc.majorDialogOpen()')
  const nAfterConfirm = await ev(cdp, '__lrc.logLen()')
  const last = await ev(cdp, '__lrc.last()')
  const after = await readState(cdp, ids)
  const stAfter = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'Y.点确认成功', okBtn === true, J(okBtn))
  assert(checks, 'Y.确认后弹窗关闭', dlgClosed === false, J(dlgClosed))
  assert(checks, 'Y.确认才落盘（日志 +1）', nAfterConfirm === before.n + 1, `${before.n} -> ${nAfterConfirm}`)
  assert(checks, 'Y.kind=selection-offset', last.kind === 'selection-offset', last.kind)
  assert(checks, 'Y.scope=[l0,l1]', eq(last.scope.lineIds.slice().sort(), [l0, l1].sort()), J(last.scope.lineIds))
  assert(checks, 'Y.弹窗变化量 = 实际 offsetMs', deltaText === `${last.delta.offsetMs > 0 ? '+' : ''}${last.delta.offsetMs} ms`, `${deltaText} vs ${last.delta.offsetMs}`)
  const d0 = after.times.l0[0] - before.times.l0[0]
  const d1 = after.times.l1[0] - before.times.l1[0]
  assert(checks, 'Y.两行位移 = offsetMs（落点）', d0 === last.delta.offsetMs && d1 === last.delta.offsetMs, `${d0} ${d1} off=${last.delta.offsetMs}`)
  assert(checks, 'Y.非参与行不动', eq(after.times.l2, before.times.l2) && eq(after.times.l3, before.times.l3), `${J(after.times.l2)} ${J(after.times.l3)}`)
  assert(checks, 'Y.确认后命令式样式清理', stAfter.transform === '' && stAfter.zIndex === '' && stAfter.cursor === '', J(stAfter))
}

// Z. 取消路径：取消按钮 / Esc 均不落盘、块弹回原位
async function testZ(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: true })')

  // Z1: 点「取消」
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  const dlgOpen = await ev(cdp, '__lrc.majorDialogOpen()')
  const stHeld = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'Z1.拖动 → 弹窗出现', dlgOpen === true, J(dlgOpen))
  assert(checks, 'Z1.弹窗中块仍保留临时 transform', typeof stHeld.transform === 'string' && stHeld.transform.indexOf('translate3d') === 0, J(stHeld))
  const okBtn = await ev(cdp, '__lrc.clickMajorCancel()')
  await sleep(80)
  const dlgClosed = await ev(cdp, '__lrc.majorDialogOpen()')
  const after = await readState(cdp, ids)
  const stAfter = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'Z1.点取消成功', okBtn === true, J(okBtn))
  assert(checks, 'Z1.取消后弹窗关闭', dlgClosed === false, J(dlgClosed))
  assert(checks, 'Z1.取消不落盘（日志不变）', after.n === before.n, `${before.n} -> ${after.n}`)
  assert(checks, 'Z1.取消不落盘（行起点不变）', eq(after.times.l0, before.times.l0) && eq(after.times.l1, before.times.l1), `${J(after.times.l0)} ${J(after.times.l1)}`)
  assert(checks, 'Z1.取消 → 块弹回（transform 清空）', stAfter.transform === '', J(stAfter))
  assert(checks, 'Z1.取消 → 层级/光标清理', stAfter.zIndex === '' && stAfter.cursor === '', J(stAfter))

  // Z2: Esc 取消
  const selKeep = await ev(cdp, '__lrc.sel()')
  assert(checks, 'Z2.setup 选区保持 [l0,l1]', eq(selKeep.lineIds, [l0, l1]), J(selKeep))
  const before2 = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  assert(checks, 'Z2.拖动 → 弹窗出现', (await ev(cdp, '__lrc.majorDialogOpen()')) === true)
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Escape', 'Escape', 27)
  await sleep(80)
  const dlgClosed2 = await ev(cdp, '__lrc.majorDialogOpen()')
  const after2 = await readState(cdp, ids)
  const stAfter2 = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'Z2.Esc → 弹窗关闭', dlgClosed2 === false, J(dlgClosed2))
  assert(checks, 'Z2.Esc → 日志不变', after2.n === before2.n, `${before2.n} -> ${after2.n}`)
  assert(checks, 'Z2.Esc → 行起点不变', eq(after2.times.l0, before2.times.l0), `${J(before2.times.l0)} -> ${J(after2.times.l0)}`)
  assert(checks, 'Z2.Esc → 块弹回', stAfter2.transform === '', J(stAfter2))
}

// AA. 弹窗内「以后不再显示」：勾选+确认 → 关总开关并持久化；再拖不弹、立即落盘
async function testAA(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: true })')
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  assert(checks, 'AA.拖动 → 弹窗出现', (await ev(cdp, '__lrc.majorDialogOpen()')) === true)
  const checked = await ev(cdp, '__lrc.toggleMajorDontShow()')
  assert(checks, 'AA.勾选「以后不再显示」', checked === true, J(checked))
  await ev(cdp, '__lrc.clickMajorConfirm()')
  await sleep(120)
  const setting = await ev(cdp, '__lrc.settings().confirmMajorChange')
  const raw = await ev(cdp, '__lrc.storedSettingsRaw()')
  assert(checks, 'AA.确认后 settings.confirmMajorChange=false', setting === false, J(setting))
  assert(checks, 'AA.且已持久化到 localStorage', typeof raw === 'string' && raw.indexOf('"confirmMajorChange":false') >= 0, String(raw))

  // 再拖多选 → 无弹窗、pointerup 后立即一条 selection-offset
  const before2 = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  const dlgNow = await ev(cdp, '__lrc.majorDialogOpen()')
  const n2 = await ev(cdp, '__lrc.logLen()')
  const last2 = await ev(cdp, '__lrc.last()')
  assert(checks, 'AA.关开关后再拖 → 无弹窗', dlgNow === false, J(dlgNow))
  assert(checks, 'AA.关开关后再拖 → 立即落盘 +1', n2 === before2.n + 1, `${before2.n} -> ${n2}`)
  assert(checks, 'AA.且 kind=selection-offset', last2.kind === 'selection-offset', last2.kind)
}

// AB. 拒绝提示 toast：blocked 拖动 / 混合微调各弹一条；~3.5s 自动消失；同文案去重
async function testAB(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  const u = await ev(cdp, `__lrc.addBlank('未打轴AB')`)
  await sleep(80)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)

  // 1) 混合集合拖动 → blocked → toast 含「未打轴」（不弹确认框）
  await clickBlock(cdp, l0)
  await clickBlock(cdp, u, MOD.ctrl)
  const n0 = await ev(cdp, '__lrc.logLen()')
  await dragBlock(cdp, l0, dx)
  const toastOn = await ev(cdp, '__lrc.toastOpen()')
  const toastMsg = await ev(cdp, '__lrc.toastText()')
  const dlg = await ev(cdp, '__lrc.majorDialogOpen()')
  assert(checks, 'AB.混合拖动 → 出现提示', toastOn === true, J(toastOn))
  assert(checks, 'AB.提示文本含「未打轴」', typeof toastMsg === 'string' && toastMsg.indexOf('未打轴') >= 0, J(toastMsg))
  assert(checks, 'AB.混合拖动 → 零日志', (await ev(cdp, '__lrc.logLen()')) === n0, `${n0}`)
  assert(checks, 'AB.混合拖动不弹确认框', dlg === false, J(dlg))

  // 2) ~3.5s 后自动消失
  await sleep(3700)
  const toastGone = await ev(cdp, '__lrc.toastOpen()')
  assert(checks, 'AB.~3.5s 后提示自动消失', toastGone === false, J(toastGone))

  // 3) 混合集合连按方向键微调 N 次 → 同文案仅一条（去重，不刷新计时）
  await clickBlock(cdp, l0)
  await clickBlock(cdp, u, MOD.ctrl)
  await ev(cdp, '__lrc.blur()')
  const seq0 = await ev(cdp, '__lrc.toastSeq()')
  for (let i = 0; i < 5; i += 1) await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  await sleep(50)
  const seq1 = await ev(cdp, '__lrc.toastSeq()')
  const toastMsg2 = await ev(cdp, '__lrc.toastText()')
  assert(checks, 'AB.连按 5 次微调 → 仅一条新提示（seq +1）', seq1 === seq0 + 1, `${seq0} -> ${seq1}`)
  assert(checks, 'AB.微调提示文本含「未打轴」', typeof toastMsg2 === 'string' && toastMsg2.indexOf('未打轴') >= 0, J(toastMsg2))
}

/* -------- 第五批 AC~AI：行级时间戳输入 / 清空 / 解析规则 / 导出防复活 -------- */

/** 打开第 index 行的行操作弹窗并等一帧。 */
async function openLineSheet(cdp, index) {
  await ev(cdp, `__lrc.openSheet(${index})`)
  await sleep(200)
}

// AC. 行级输入纯数字 = 秒；保存后才换算并归一化呈现
async function testAC(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  assert(checks, 'AC.弹窗打开', (await ev(cdp, '__lrc.dialogOpen()')) === true, 'dialog')

  // 初值 = 回放行时间 00:12.120（不是文档基线，也不是行级数组下标）
  const init = await ev(cdp, '__lrc.lineTimeInputValue()')
  assert(checks, 'AC.行级初值 = 回放值 00:12.120', init === '00:12.120', J(init))

  // 纯数字 125 = 125 秒（不是 125 毫秒）
  await ev(cdp, `__lrc.setLineTimeInput('125')`)
  await sleep(30)
  assert(checks, 'AC.125 合法（非 aria-invalid）', (await ev(cdp, '__lrc.lineTimeInvalid()')) === false, 'invalid')
  assert(checks, 'AC.编辑期间保持原文 125（不改写）', (await ev(cdp, '__lrc.lineTimeInputValue()')) === '125', J(await ev(cdp, '__lrc.lineTimeInputValue()')))

  const n0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const t = await ev(cdp, `__lrc.times(${J(l0)})`)
  assert(checks, 'AC.保存落一条日志', n1 === n0 + 1, `${n0} -> ${n1}`)
  assert(checks, 'AC.125 秒 = 125000ms', eq(t, [125000]), J(t))

  // 重开弹窗 → 归一化呈现 02:05.000（大数进位）
  await openLineSheet(cdp, 0)
  const shown = await ev(cdp, '__lrc.lineTimeInputValue()')
  assert(checks, 'AC.保存后归一化呈现 02:05.000', shown === '02:05.000', J(shown))
  await ev(cdp, '__lrc.closeDialog()')
}

// AD. 归一化时机：编辑与失焦都不改写原文，保存时才归一化（共用解析函数）
async function testAD(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)

  // 非零填充的 mm:ss（1:5）—— 若在失焦时归一化，会被改写成 01:05.000
  await ev(cdp, `__lrc.setLineTimeInput('1:5')`)
  await sleep(30)
  assert(checks, 'AD.编辑期间原文 1:5', (await ev(cdp, '__lrc.lineTimeInputValue()')) === '1:5', J(await ev(cdp, '__lrc.lineTimeInputValue()')))
  // 聚焦再失焦：仍不得改写
  await ev(cdp, `(function(){ var el = __lrc.lineTimeInputEl(); el.focus(); el.blur(); return true; })()`)
  await sleep(30)
  assert(checks, 'AD.失焦仍为原文 1:5（归一化推迟到保存）', (await ev(cdp, '__lrc.lineTimeInputValue()')) === '1:5', J(await ev(cdp, '__lrc.lineTimeInputValue()')))

  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  const t = await ev(cdp, `__lrc.times(${J(l0)})`)
  assert(checks, 'AD.1:5 = 65000ms', eq(t, [65000]), J(t))
  await openLineSheet(cdp, 0)
  assert(checks, 'AD.保存后归一化呈现 01:05.000', (await ev(cdp, '__lrc.lineTimeInputValue()')) === '01:05.000', J(await ev(cdp, '__lrc.lineTimeInputValue()')))
  await ev(cdp, '__lrc.closeDialog()')
}

// AE. 清空行级时间：只清时间，保留字级切分（弹窗槽位仍在，显示未打轴）
async function testAE(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)

  // setup：l0 有行时间 + 2 个字级
  assert(checks, 'AE.setup 行时间 [12120]', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AE.setup 字级 [12008,13600]', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))

  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  assert(checks, 'AE.空串合法（非 aria-invalid）', (await ev(cdp, '__lrc.lineTimeInvalid()')) === false, 'invalid')
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  // 保存前确认（l0 有字级时间，清行级会连带清字级）：点「继续保存」放行
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)

  const last = await ev(cdp, '__lrc.last()')
  assert(checks, 'AE.落一条 manual-timestamp', last.kind === 'manual-timestamp', J(last.kind))
  assert(checks, 'AE.delta.mode = clear-timestamps', last.delta && last.delta.mode === 'clear-timestamps', J(last.delta))
  assert(checks, 'AE.清空后行时间 []', eq(await ev(cdp, `__lrc.times(${J(l0)})`), []), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AE.清空后字级时间全 null', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [null, null]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))

  // 保留切分的关键证据：重开弹窗仍有 2 个槽位（deriveVisibleLines 未抹掉 wordTimestamps）
  await openLineSheet(cdp, 0)
  assert(checks, 'AE.重开弹窗仍有 2 个字级槽位（切分保留）', (await ev(cdp, '__lrc.wordInputCount()')) === 2, String(await ev(cdp, '__lrc.wordInputCount()')))
  assert(checks, 'AE.字级槽位显示未打轴（空值）', (await ev(cdp, '__lrc.wordInputValue(0)')) === '' && (await ev(cdp, '__lrc.wordInputValue(1)')) === '', `${J(await ev(cdp, '__lrc.wordInputValue(0)'))} ${J(await ev(cdp, '__lrc.wordInputValue(1)'))}`)
  assert(checks, 'AE.行级框显示未打轴（空值）', (await ev(cdp, '__lrc.lineTimeInputValue()')) === '', J(await ev(cdp, '__lrc.lineTimeInputValue()')))
  await ev(cdp, '__lrc.closeDialog()')
}

// AF. 清空一步撤销：行时间与字级时间一并复原（一条记录内完成）
async function testAF(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  // 保存前确认（l0 有字级时间）：点「继续保存」放行
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)

  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(60)
  assert(checks, 'AF.一步撤销 → 行时间复原 [12120]', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AF.一步撤销 → 字级复原 [12008,13600]', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))
}

// AG. 非法输入被拒：红框 / aria-invalid / 保存禁用 / 不落盘
async function testAG(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  const n0 = await ev(cdp, '__lrc.logLen()')

  // 秒 >= 60 非法
  await ev(cdp, `__lrc.setLineTimeInput('00:75')`)
  await sleep(30)
  assert(checks, 'AG.00:75 → aria-invalid=true', (await ev(cdp, '__lrc.lineTimeInvalid()')) === true, 'invalid')
  assert(checks, 'AG.00:75 → 保存禁用', (await ev(cdp, '__lrc.dialogSaveDisabled()')) === true, 'disabled')

  // 完全无法解析
  await ev(cdp, `__lrc.setLineTimeInput('abc')`)
  await sleep(30)
  assert(checks, 'AG.abc → aria-invalid=true', (await ev(cdp, '__lrc.lineTimeInvalid()')) === true, 'invalid')
  assert(checks, 'AG.abc → 保存禁用', (await ev(cdp, '__lrc.dialogSaveDisabled()')) === true, 'disabled')

  // 点禁用按钮不触发 onClick → 零落盘
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(40)
  assert(checks, 'AG.非法 → 零落盘', (await ev(cdp, '__lrc.logLen()')) === n0, `${n0}`)
  assert(checks, 'AG.非法 → 行时间不变 [12120]', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))

  // 改回合法 → 提示消失、保存可用
  await ev(cdp, `__lrc.setLineTimeInput('00:20.000')`)
  await sleep(30)
  assert(checks, 'AG.合法 → aria-invalid=false 且保存可用', (await ev(cdp, '__lrc.lineTimeInvalid()')) === false && (await ev(cdp, '__lrc.dialogSaveDisabled()')) === false, 'ok')
  await ev(cdp, '__lrc.closeDialog()')
}

// AH. 导出防复活：清空后该行导出为纯文本（无行级 / 字级标签）
async function testAH(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  const l0text = await ev(cdp, `__lrc.state().document.lines.find(function(l){return l.id===${J(l0)}}).text`)

  const before = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'AH.清空前 l0 带行级标签', before.some((s) => s.startsWith('[00:12.120]')), J(before))
  assert(checks, 'AH.清空前 l0 带字级标签', before.some((s) => s.indexOf('<00:12.008>') >= 0), J(before))

  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  // 保存前确认（l0 有字级时间）：点「继续保存」放行
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)

  const after = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  const row = after.find((s) => s.indexOf(l0text) >= 0)
  assert(checks, 'AH.清空后 l0 导出为原文纯文本', row === l0text, J(row))
  assert(checks, 'AH.清空后无行级标签（防复活）', typeof row === 'string' && !/^\[\d{2}:\d{2}/.test(row), J(row))
  assert(checks, 'AH.清空后无字级标签（防复活）', typeof row === 'string' && row.indexOf('<') < 0, J(row))
  assert(checks, 'AH.清空后导出仍 4 行歌词', after.slice(1).length === 4, J(after))
}

// AI. 日志展示：清空显示「清空时间戳」，不得显示「无时间变化」
async function testAI(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(100)
  // 保存前确认（l0 有字级时间）：点「继续保存」放行
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)

  const entry = await ev(cdp, '__lrc.last()')
  assert(checks, 'AI.清空落一条 manual-timestamp（不新增 kind）', entry.kind === 'manual-timestamp', J(entry.kind))
  const ok = await ev(cdp, `__lrc.expandLogEntry(${J(entry.id)})`)
  assert(checks, 'AI.日志条目可展开', ok === true, J(ok))
  await sleep(60)
  const txt = await ev(cdp, `__lrc.logEntryText(${J(entry.id)})`)
  assert(checks, 'AI.展开显示「清空时间戳」', typeof txt === 'string' && txt.indexOf('清空时间戳') >= 0, J(txt))
  assert(checks, 'AI.不显示「无时间变化」', typeof txt === 'string' && txt.indexOf('无时间变化') < 0, J(txt))
}

// AJ. 字级输入框走同一套解析：纯数字 = 秒（不是毫秒）
async function testAJ(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)

  // setup：l0 已打行级轴，字级框可用；两个槽位初值 00:12.008 / 00:13.600
  assert(checks, 'AJ.setup 行时间 [12120]（字级框可用）', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AJ.setup 2 个字级槽位', (await ev(cdp, '__lrc.wordInputCount()')) === 2, String(await ev(cdp, '__lrc.wordInputCount()')))
  assert(checks, 'AJ.setup 字级框未禁用', (await ev(cdp, '__lrc.wordInputs()[0].disabled')) === false, 'disabled')
  assert(checks, 'AJ.setup 字级初值 00:12.008 / 00:13.600', (await ev(cdp, '__lrc.wordInputValue(0)')) === '00:12.008' && (await ev(cdp, '__lrc.wordInputValue(1)')) === '00:13.600', `${J(await ev(cdp, '__lrc.wordInputValue(0)'))} ${J(await ev(cdp, '__lrc.wordInputValue(1)'))}`)

  // 纯数字 13 = 13 秒（不是 13 毫秒）——与行级共用 parseTimeInput
  await ev(cdp, `__lrc.setWordInput(0, '13')`)
  await sleep(30)
  assert(checks, 'AJ.编辑期间保持原文 13（不改写）', (await ev(cdp, '__lrc.wordInputValue(0)')) === '13', J(await ev(cdp, '__lrc.wordInputValue(0)')))

  const n0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  assert(checks, 'AJ.保存落一条日志', (await ev(cdp, '__lrc.logLen()')) === n0 + 1, `${n0}`)
  assert(checks, 'AJ.13 = 13000ms（另一字级不变）', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [13000, 13600]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))

  // 重开弹窗 → 归一化呈现 00:13.000
  await openLineSheet(cdp, 0)
  assert(checks, 'AJ.保存后字级归一化呈现 00:13.000', (await ev(cdp, '__lrc.wordInputValue(0)')) === '00:13.000', J(await ev(cdp, '__lrc.wordInputValue(0)')))
  await ev(cdp, '__lrc.closeDialog()')
}

// AK. 改行级时间时字级跟随平移：新字级 = 原字级 + (新行级 − 原行级)
async function testAK(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)

  // setup：行 12120，字级 [12008, 13600]
  assert(checks, 'AK.setup 行时间 [12120]', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AK.setup 字级 [12008,13600]', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))

  // 行级 13 = 13000；offset = 13000 − 12120 = 880
  await ev(cdp, `__lrc.setLineTimeInput('13')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)

  assert(checks, 'AK.行级 = 13000', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [13000]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AK.字级随行级平移 +880 → [12888,14480]', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12888, 14480]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))
}

/* -------------------------------- driver ------------------------------ */
async function testPRE(cdp, checks) {
  assert(checks, 'PRE.kernelReady', await ev(cdp, '__lrc.kernelReady()'), '')
  assert(checks, 'PRE.clockPatched', await ev(cdp, '__lrc.clockPatched()'), J(await ev(cdp, '__lrc.clockPatchError()')))
  const dur = await setupAudio(cdp)
  assert(checks, 'PRE.audioDurationMs > 0', typeof dur === 'number' && dur > 0, String(dur))
  const spec = await ev(cdp, '__lrc.audioSpec()')
  assert(checks, 'PRE.spec', !!spec && spec.durationMs > 0, J(spec))
  assert(checks, 'PRE.peakState ready', (await ev(cdp, '__lrc.peakState()')) === 'ready', J(await ev(cdp, '__lrc.peakState()')))
  const pk = await ev(cdp, '__lrc.peaks(0, 10000, 200)')
  assert(checks, 'PRE.peaks ok', typeof pk === 'string' && pk.indexOf('ok:') === 0, String(pk))
  // 播放驱动
  const ok = await armPlayback(cdp, 13000)
  assert(checks, 'PRE.playing', ok, '')
  const t = await ev(cdp, '__lrc.audioTimeMs()')
  assert(checks, 'PRE.audioTimeMs ≈ 13000', Math.abs(t - 13000) < 200, String(t))
}

/* ---------------- AL~AX：视口跟随 / 屏外箭头 / 三项设置 ---------------- */

// AL：屏内越过触发点 → 平滑翻页（有中间值，非瞬移）
async function testAL(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
  await setupAudio(cdp)
  await setView(cdp, 12000, 5000)
  const ok = await armPlayback(cdp, 13000)
  assert(checks, 'AL.开始播放', ok, '')
  await sleep(60)
  const pre = await viewStart(cdp)
  await ev(cdp, '__lrc.recordStart()')
  await advanceTo(cdp, 16200, 320) // offset 4200 = 0.84W → 触发
  const samples = await ev(cdp, '__lrc.recStop()')
  const final = await viewStart(cdp)
  const mid = distinctValues(samples, 12001, 15190)
  assert(checks, 'AL.起跳前 viewStart≈12000', Math.abs(pre - 12000) <= 3, String(pre))
  assert(checks, 'AL.动画中间值≥3（平滑非瞬移）', mid.length >= 3, J(mid))
  assert(checks, 'AL.final≈15200±3', Math.abs(final - 15200) <= 3, String(final))
  assert(checks, 'AL.isPlaying 真', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
}

// AM：播放头已在屏外 → 直接跳（无中间值）
async function testAM(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
  await setupAudio(cdp)
  await setView(cdp, 12000, 5000)
  const ok = await armPlayback(cdp, 13000)
  assert(checks, 'AM.开始播放', ok, '')
  await sleep(60)
  await ev(cdp, '__lrc.recordStart()')
  await advanceTo(cdp, 18000, 320) // offset 6000 = 1.2W → 屏外
  const samples = await ev(cdp, '__lrc.recStop()')
  const final = await viewStart(cdp)
  const mid = distinctValues(samples, 12001, 16995)
  assert(checks, 'AM.屏外直跳无中间值', mid.length === 0, J(mid))
  assert(checks, 'AM.final≈17000±2', Math.abs(final - 17000) <= 2, String(final))
}

// AN：翻页到位后不重复触发（单调不减、不冲过目标）
async function testAN(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
  await setupAudio(cdp)
  await setView(cdp, 12000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  await ev(cdp, '__lrc.recordStart()')
  await advanceTo(cdp, 16200, 500)
  const samples = await ev(cdp, '__lrc.recStop()')
  const final = await viewStart(cdp)
  let mono = true
  for (let i = 1; i < samples.length; i++) if (samples[i].s < samples[i - 1].s - 0.5) mono = false
  const maxS = samples.reduce((m, s) => Math.max(m, s.s), -Infinity)
  const mid = distinctValues(samples, 12001, 15190)
  assert(checks, 'AN.final≈15200±3', Math.abs(final - 15200) <= 3, String(final))
  assert(checks, 'AN.单调不减', mono, '')
  assert(checks, 'AN.不冲过目标 max ≤ target+1', maxS <= 15201, String(maxS))
  assert(checks, 'AN.动画中间值≥4', mid.length >= 4, J(mid))
}

// AO：动画进行中的用户手势 → 立即停在当前位置
async function testAO(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: true, followResumeMode: 'snap' })`)
  await setupAudio(cdp)
  await setView(cdp, 12000, 5000)
  const ok = await armPlayback(cdp, 13000)
  assert(checks, 'AO.开始播放', ok, '')
  await sleep(60)
  await ev(cdp, '__lrc.setClockMs(16200)')
  await sleep(70) // 动画进行中
  const p = await stripPoint(cdp)
  await wheelAt(cdp, p.x, p.y, 0, 40)
  await sleep(250) // ≥2.5× 滚轮收敛（~100ms）：取样前先落定
  const vA = await viewStart(cdp)
  await sleep(150)
  const vB = await viewStart(cdp)
  assert(checks, 'AO.手势后视口落定且不再推进 |vB-vA|<=0.5', Math.abs(vB - vA) <= 0.5, `${vA} -> ${vB}`)
  assert(checks, 'AO.滚轮真暂停 isPlaying=false', (await ev(cdp, '__lrc.isPlaying()')) === false, '')
  assert(checks, 'AO.停在中间位置（非终点15200）', Math.abs(vB - 15200) > 5, String(vB))
}

// AP：拖块挂起（snap 子案：松手立即拉回；pause 子案：松手不拉回） 
async function testAP(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ confirmMajorChange: false, followResumeMode: 'snap' })`)
  await setupAudio(cdp)
  await setView(cdp, 11000, 5000)
  await armPlayback(cdp, 13000) // offset 2000 = 0.4W 安全区
  await sleep(60)
  const blk = await pickBlockPoint(cdp)
  await ev(cdp, '__lrc.recordStart()')
  await pressAt(cdp, blk.x, blk.y)
  await sleep(30)
  await ev(cdp, '__lrc.setClockMs(15250)') // offset 0.85W（无挂起会触发）
  await sleep(120)
  const during = await viewStart(cdp)
  await moveTo(cdp, blk.x + 30, blk.y)
  await sleep(20)
  await moveTo(cdp, blk.x + 55, blk.y)
  await sleep(20)
  await releaseAt(cdp, blk.x + 55, blk.y)
  await sleep(400)
  const samples = await ev(cdp, '__lrc.recStop()')
  const final = await viewStart(cdp)
  const mid = distinctValues(samples, 11001, 14245)
  assert(checks, 'AP.snap 挂起期视口不动 |during-11000|<=2', Math.abs(during - 11000) <= 2, String(during))
  assert(checks, 'AP.snap 松手后动画中间值≥3', mid.length >= 3, J(mid))
  assert(checks, 'AP.snap final≈14250±3', Math.abs(final - 14250) <= 3, String(final))

  // pause 子案：松手不拉回，且此后持续不跟随
  await ev(cdp, '__lrc.setFollowPaused(false)')
  await ev(cdp, '__lrc.setClockMs(13000)')
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'pause' })`)
  await setView(cdp, 11000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  const blk2 = await pickBlockPoint(cdp)
  await pressAt(cdp, blk2.x, blk2.y)
  await sleep(30)
  await ev(cdp, '__lrc.setClockMs(15250)')
  await sleep(120)
  await moveTo(cdp, blk2.x + 30, blk2.y)
  await sleep(20)
  await moveTo(cdp, blk2.x + 55, blk2.y)
  await sleep(20)
  await releaseAt(cdp, blk2.x + 55, blk2.y)
  await sleep(300)
  const afterRelease = await viewStart(cdp)
  await ev(cdp, '__lrc.setClockMs(18000)')
  await sleep(200)
  const afterMore = await viewStart(cdp)
  assert(checks, 'AP.pause 松手后不拉回 |afterRelease-11000|<=2', Math.abs(afterRelease - 11000) <= 2, String(afterRelease))
  assert(checks, 'AP.pause 继续播放仍不跟随 |afterMore-11000|<=2', Math.abs(afterMore - 11000) <= 2, String(afterMore))
}

// AQ：B 模式 + 滚轮平移 → followPaused；再按播放不瞬移（A 模式对照会拉回）
async function testAQ(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: false, followResumeMode: 'pause' })`)
  await setupAudio(cdp)
  await ev(cdp, '__lrc.setFollowPaused(false)')
  await setView(cdp, 12000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  const p = await stripPoint(cdp)
  await wheelAt(cdp, p.x, p.y, 0, 40)
  await sleep(250) // ≥2.5× 滚轮收敛（~100ms）：基线取落定后值
  const V0 = await viewStart(cdp)
  assert(checks, 'AQ.B 滚轮后仍在播放（pauseAudioOnPan 关）', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
  assert(checks, 'AQ.B 滚轮确实平移了视口 V0>12000', V0 > 12000 + 5, String(V0))
  const geom = await viewGeom(cdp)
  const wheelTarget = 12000 + (40 * 1.0) / geom.pixelsPerMs
  assert(checks, 'AQ.B 滚轮最终收敛到目标 ±3', Math.abs(V0 - wheelTarget) <= 3, `${V0} vs ${wheelTarget}`)
  await ev(cdp, '__lrc.pauseAudio()')
  await sleep(30)
  await ev(cdp, '__lrc.playAudio()')
  await sleep(120)
  const V1 = await viewStart(cdp)
  assert(checks, 'AQ.B 再按播放不瞬移 |V1-V0|<=2', Math.abs(V1 - V0) <= 2, `${V0} -> ${V1}`)
  await ev(cdp, '__lrc.setClockMs(18000)')
  await sleep(200)
  const V2 = await viewStart(cdp)
  assert(checks, 'AQ.B 播放头跑远仍不跟随 |V2-V0|<=2', Math.abs(V2 - V0) <= 2, `${V0} -> ${V2}`)

  // A 模式对照：snap → 出屏后自动拉回
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
  await ev(cdp, '__lrc.setFollowPaused(false)')
  await ev(cdp, '__lrc.setClockMs(13000)')
  await setView(cdp, 12000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  const p2 = await stripPoint(cdp)
  await wheelAt(cdp, p2.x, p2.y, 0, 40)
  await sleep(80)
  await ev(cdp, '__lrc.setClockMs(18000)')
  await sleep(320)
  const V3 = await viewStart(cdp)
  assert(checks, 'AQ.A 对照：出屏后拉回 ≈17000', Math.abs(V3 - 17000) <= 3, String(V3))
}

// AR：B 模式 + 滚动条拖拽 → followPaused；再按播放不瞬移（A 模式对照会拉回）
async function testAR(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: false, followResumeMode: 'pause' })`)
  await setupAudio(cdp)
  await ev(cdp, '__lrc.setFollowPaused(false)')
  await setView(cdp, 12000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  const th = await ev(cdp, '__lrc.scrollbarThumbRect()')
  assert(checks, 'AR.拇指可见', !!th && th.width > 0, J(th))
  await pressAt(cdp, Math.round(th.x), Math.round(th.y))
  await sleep(30)
  await moveTo(cdp, Math.round(th.x + 10), Math.round(th.y))
  await sleep(30)
  await releaseAt(cdp, Math.round(th.x + 10), Math.round(th.y))
  await sleep(80)
  const V0 = await viewStart(cdp)
  assert(checks, 'AR.B 拖拽确实平移了视口 V0>12000', V0 > 12000 + 100, String(V0))
  assert(checks, 'AR.B 拖拽未暂停（pauseAudioOnPan 关）', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
  await ev(cdp, '__lrc.pauseAudio()')
  await sleep(30)
  await ev(cdp, '__lrc.playAudio()')
  await sleep(120)
  const V1 = await viewStart(cdp)
  assert(checks, 'AR.B 再按播放不瞬移 |V1-V0|<=2', Math.abs(V1 - V0) <= 2, `${V0} -> ${V1}`)
  await ev(cdp, '__lrc.setClockMs(30000)')
  await sleep(200)
  const V2 = await viewStart(cdp)
  assert(checks, 'AR.B 播放头跑远仍不跟随 |V2-V0|<=2', Math.abs(V2 - V0) <= 2, `${V0} -> ${V2}`)

  // A 模式对照：snap → 出屏后自动拉回
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'snap' })`)
  await ev(cdp, '__lrc.setFollowPaused(false)')
  await ev(cdp, '__lrc.setClockMs(13000)')
  await setView(cdp, 12000, 5000)
  await armPlayback(cdp, 13000)
  await sleep(60)
  const th2 = await ev(cdp, '__lrc.scrollbarThumbRect()')
  await pressAt(cdp, Math.round(th2.x), Math.round(th2.y))
  await sleep(30)
  await moveTo(cdp, Math.round(th2.x + 10), Math.round(th2.y))
  await sleep(30)
  await releaseAt(cdp, Math.round(th2.x + 10), Math.round(th2.y))
  await sleep(80)
  await ev(cdp, '__lrc.setClockMs(30000)')
  await sleep(320)
  const V3 = await viewStart(cdp)
  assert(checks, 'AR.A 对照：出屏后拉回 ≈29000', Math.abs(V3 - 29000) <= 3, String(V3))
}

// AS：B 模式上限跟随 → 点归位按钮 → 拉回（带动画）+ 恢复跟随
async function testAS(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'pause', pauseAudioOnPan: false })`)
  await setupAudio(cdp)
  await setView(cdp, 10000, 5000)
  await ev(cdp, '__lrc.setFollowPaused(true)')
  await armPlayback(cdp, 18000) // offset 8000 = 1.6W 屏外右侧
  await sleep(150)
  assert(checks, 'AS.屏外箭头出现', await ev(cdp, '__lrc.hintVisible()'), String(await ev(cdp, '__lrc.hintDisplay()')))
  assert(checks, 'AS.侧别 right', (await ev(cdp, '__lrc.hintSide()')) === 'right', String(await ev(cdp, '__lrc.hintSide()')))
  assert(checks, 'AS.归位按钮同时出现', (await ev(cdp, '__lrc.resetDisplay()')) !== 'none', String(await ev(cdp, '__lrc.resetDisplay()')))
  const rr = await ev(cdp, '__lrc.resetRect()')
  assert(checks, 'AS.归位按钮 rect 可命中', !!rr && rr.width > 0, J(rr))
  await ev(cdp, '__lrc.recordStart()')
  await pressAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(30)
  await releaseAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(400)
  const samples = await ev(cdp, '__lrc.recStop()')
  const final = await viewStart(cdp)
  const mid = distinctValues(samples, 10001, 16990)
  assert(checks, 'AS.归位动画中间值≥3', mid.length >= 3, J(mid))
  assert(checks, 'AS.归位到 17000±3', Math.abs(final - 17000) <= 3, String(final))
  await ev(cdp, '__lrc.setClockMs(24000)')
  await sleep(320)
  const final2 = await viewStart(cdp)
  assert(checks, 'AS.归位后恢复跟随 ≈23000', Math.abs(final2 - 23000) <= 3, String(final2))
}

// AT：屏外箭头出现 / 消失 / 侧别（含归位同步）
async function testAT(cdp, checks) {
  await setupAudio(cdp)
  await setView(cdp, 10000, 5000)
  await ev(cdp, '__lrc.seekAudio(4000)')
  await sleep(120)
  assert(checks, 'AT.左侧箭头显示', await ev(cdp, '__lrc.hintVisible()'), String(await ev(cdp, '__lrc.hintDisplay()')))
  assert(checks, 'AT.侧别 left', (await ev(cdp, '__lrc.hintSide()')) === 'left', String(await ev(cdp, '__lrc.hintSide()')))
  assert(checks, 'AT.箭头文字 ◀', (await ev(cdp, '__lrc.hintText()')) === '◀', String(await ev(cdp, '__lrc.hintText()')))
  assert(checks, 'AT.归位按钮显示', (await ev(cdp, '__lrc.resetDisplay()')) !== 'none', String(await ev(cdp, '__lrc.resetDisplay()')))
  await ev(cdp, '__lrc.seekAudio(18000)')
  await sleep(120)
  assert(checks, 'AT.右侧箭头显示', await ev(cdp, '__lrc.hintVisible()'), String(await ev(cdp, '__lrc.hintDisplay()')))
  assert(checks, 'AT.侧别 right', (await ev(cdp, '__lrc.hintSide()')) === 'right', String(await ev(cdp, '__lrc.hintSide()')))
  assert(checks, 'AT.箭头文字 ▶', (await ev(cdp, '__lrc.hintText()')) === '▶', String(await ev(cdp, '__lrc.hintText()')))
  await ev(cdp, '__lrc.seekAudio(13000)')
  await sleep(120)
  assert(checks, 'AT.视窗内箭头隐藏', (await ev(cdp, '__lrc.hintDisplay()')) === 'none', String(await ev(cdp, '__lrc.hintDisplay()')))
  assert(checks, 'AT.视窗内归位隐藏', (await ev(cdp, '__lrc.resetDisplay()')) === 'none', String(await ev(cdp, '__lrc.resetDisplay()')))
}

// AU：箭头拖动（只往视窗内、反向拖不动；拖动中保持挂载）
async function testAU(cdp, checks) {
  await setupAudio(cdp)
  await setView(cdp, 10000, 5000)
  await ev(cdp, '__lrc.setFollowPaused(true)')
  await ev(cdp, '__lrc.seekAudio(20000)')
  await sleep(150)
  const hr = await ev(cdp, '__lrc.hintRect()')
  const host = await ev(cdp, '__lrc.hintHostRect()')
  const geom = await viewGeom(cdp)
  const W = geom.viewportWidthPx
  const ppms = geom.pixelsPerMs
  assert(checks, 'AU.右侧箭头存在', (await ev(cdp, '__lrc.hintSide()')) === 'right', String(await ev(cdp, '__lrc.hintSide()')))
  await pressAt(cdp, Math.round(hr.x), Math.round(hr.y))
  await sleep(40)
  const t1 = await ev(cdp, '__lrc.audioTimeMs()')
  const exp1 = 10000 + (W - 14) / ppms
  assert(checks, 'AU.按下→播放头瞬移到箭头处', Math.abs(t1 - exp1) < 80, `${t1} vs ${exp1}`)
  assert(checks, 'AU.拖动中不透明度 0 且仍挂载', (await ev(cdp, '__lrc.hintOpacity()')) === '0' && (await ev(cdp, '__lrc.hintMounted()')), `op=${await ev(cdp, '__lrc.hintOpacity()')}`)
  await moveTo(cdp, Math.round(host.left + W * 0.5), Math.round(hr.y))
  await sleep(40)
  const t2 = await ev(cdp, '__lrc.audioTimeMs()')
  const exp2 = 10000 + (W * 0.5) / ppms
  assert(checks, 'AU.拖到中部 ≈ 视窗中点时间', Math.abs(t2 - exp2) < 80, `${t2} vs ${exp2}`)
  await moveTo(cdp, Math.round(host.left + W + 300), Math.round(hr.y))
  await sleep(40)
  const t3 = await ev(cdp, '__lrc.audioTimeMs()')
  const exp3 = 10000 + W / ppms
  assert(checks, 'AU.反向拖出右侧被 clamp 到右边界', Math.abs(t3 - exp3) < 80, `${t3} vs ${exp3}`)
  await moveTo(cdp, Math.round(host.left + W * 0.3), Math.round(hr.y))
  await sleep(40)
  const t4 = await ev(cdp, '__lrc.audioTimeMs()')
  const exp4 = 10000 + (W * 0.3) / ppms
  assert(checks, 'AU.拖到 30% 位置', Math.abs(t4 - exp4) < 80, `${t4} vs ${exp4}`)
  await releaseAt(cdp, Math.round(host.left + W * 0.3), Math.round(hr.y))
  await sleep(150)
  assert(checks, 'AU.松手后箭头隐藏', (await ev(cdp, '__lrc.hintDisplay()')) === 'none', String(await ev(cdp, '__lrc.hintDisplay()')))
  assert(checks, 'AU.松手后不透明度复位 1', (await ev(cdp, '__lrc.hintOpacity()')) === '1', String(await ev(cdp, '__lrc.hintOpacity()')))
  assert(checks, 'AU.松手后仍挂载', await ev(cdp, '__lrc.hintMounted()'), '')
}

// AV：三项设置的默认值 / 持久化 / 非法值白名单回退
async function testAV(cdp, checks) {
  await ev(cdp, `localStorage.removeItem('lrc-editor:lrc-editor/settings')`)
  await reset(cdp)
  const d = await ev(cdp, '__lrc.settings()')
  assert(checks, 'AV.默认 followResumeMode=snap', d.followResumeMode === 'snap', String(d.followResumeMode))
  assert(checks, 'AV.默认 pauseAudioOnPan=true', d.pauseAudioOnPan === true, String(d.pauseAudioOnPan))
  assert(checks, 'AV.默认 pauseAudioOnSeek=true', d.pauseAudioOnSeek === true, String(d.pauseAudioOnSeek))
  await ev(cdp, `__lrc.updateSettings({ followResumeMode: 'pause', pauseAudioOnPan: false, pauseAudioOnSeek: false })`)
  await sleep(400)
  const raw = await ev(cdp, '__lrc.storedSettingsRaw()')
  assert(checks, 'AV.写盘 followResumeMode:pause', typeof raw === 'string' && raw.indexOf('"followResumeMode":"pause"') >= 0, String(raw).slice(0, 220))
  assert(checks, 'AV.写盘 pauseAudioOnPan:false', typeof raw === 'string' && raw.indexOf('"pauseAudioOnPan":false') >= 0, String(raw).slice(0, 220))
  assert(checks, 'AV.写盘 pauseAudioOnSeek:false', typeof raw === 'string' && raw.indexOf('"pauseAudioOnSeek":false') >= 0, String(raw).slice(0, 220))
  const bad = await ev(cdp, `__lrc.hydrateSettings({ followResumeMode: 'nope', pauseAudioOnPan: 'yes', pauseAudioOnSeek: 123 })`)
  assert(checks, 'AV.非法值回退 [snap,true,true]', eq([bad.followResumeMode, bad.pauseAudioOnPan, bad.pauseAudioOnSeek], ['snap', true, true]), J([bad.followResumeMode, bad.pauseAudioOnPan, bad.pauseAudioOnSeek]))
  const good = await ev(cdp, `__lrc.hydrateSettings({ followResumeMode: 'pause', pauseAudioOnPan: false, pauseAudioOnSeek: false })`)
  assert(checks, 'AV.合法值 [pause,false,false]', eq([good.followResumeMode, good.pauseAudioOnPan, good.pauseAudioOnSeek], ['pause', false, false]), J([good.followResumeMode, good.pauseAudioOnPan, good.pauseAudioOnSeek]))
}

// AW：平移视窗 → 暂停音频（范围=滚动条拖拽 + 滚轮；ctrl+滚轮缩放不触发）
async function testAW(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: true })`)
  await setupAudio(cdp)
  let ok = await armPlayback(cdp, 13000)
  assert(checks, 'AW.a 开始播放', ok, '')
  const th = await ev(cdp, '__lrc.scrollbarThumbRect()')
  assert(checks, 'AW.拇指可见', !!th && th.width > 0, J(th))
  await pressAt(cdp, Math.round(th.x), Math.round(th.y))
  await sleep(60)
  assert(checks, 'AW.a 拇指按下即暂停', (await ev(cdp, '__lrc.isPlaying()')) === false, '')
  await moveTo(cdp, Math.round(th.x + 40), Math.round(th.y))
  await sleep(30)
  await releaseAt(cdp, Math.round(th.x + 40), Math.round(th.y))
  await sleep(60)
  assert(checks, 'AW.a 松手后仍暂停', (await ev(cdp, '__lrc.isPlaying()')) === false, '')

  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: false })`)
  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AW.b 开始播放', ok, '')
  let p = await stripPoint(cdp)
  await wheelAt(cdp, p.x, p.y, 0, 40)
  await sleep(60)
  assert(checks, 'AW.b 滚轮不暂停（设置关）', (await ev(cdp, '__lrc.isPlaying()')) === true, '')

  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnPan: true })`)
  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AW.c 开始播放', ok, '')
  p = await stripPoint(cdp)
  await wheelAt(cdp, p.x, p.y, 0, 40)
  await sleep(60)
  assert(checks, 'AW.c 滚轮即暂停', (await ev(cdp, '__lrc.isPlaying()')) === false, '')

  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AW.d 开始播放', ok, '')
  const before = await ev(cdp, '__lrc.viewInfo()')
  await wheelAt(cdp, p.x, p.y, 0, -100, MOD.ctrl)
  await sleep(60)
  const after = await ev(cdp, '__lrc.viewInfo()')
  assert(checks, 'AW.d 缩放改变 ppms', Math.abs(after.pixelsPerMs - before.pixelsPerMs) > 1e-9, `${before.pixelsPerMs} -> ${after.pixelsPerMs}`)
  assert(checks, 'AW.d 缩放不暂停', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
}

// AX：移动播放头 → 暂停音频（范围=尺子擦洗 + 箭头拖动；缩放 / 打轴不触发）
async function testAX(cdp, checks) {
  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnSeek: true })`)
  await setupAudio(cdp)
  let ok = await armPlayback(cdp, 13000)
  assert(checks, 'AX.a 开始播放', ok, '')
  let rr = await ev(cdp, '__lrc.rulerRect()')
  await pressAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(60)
  assert(checks, 'AX.a 尺子按下即暂停', (await ev(cdp, '__lrc.isPlaying()')) === false, '')
  await releaseAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(60)
  assert(checks, 'AX.a 松手后仍暂停', (await ev(cdp, '__lrc.isPlaying()')) === false, '')

  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnSeek: false })`)
  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AX.b 开始播放', ok, '')
  rr = await ev(cdp, '__lrc.rulerRect()')
  await pressAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(50)
  await releaseAt(cdp, Math.round(rr.x), Math.round(rr.y))
  await sleep(60)
  assert(checks, 'AX.b 尺子不暂停（设置关）', (await ev(cdp, '__lrc.isPlaying()')) === true, '')

  await ev(cdp, `__lrc.updateSettings({ pauseAudioOnSeek: true })`)
  const ids = await ev(cdp, '__lrc.ids()')
  await ev(cdp, `__lrc.store.getState().selectLine(${J(ids[0])})`)
  await ev(cdp, '__lrc.blur()')
  const n0 = await ev(cdp, '__lrc.logLen()')
  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AX.c 开始播放', ok, '')
  await keyPress(cdp, 'Space', ' ', 32)
  await sleep(80)
  assert(checks, 'AX.c 打轴不暂停', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
  assert(checks, 'AX.c 打轴落一条日志', (await ev(cdp, '__lrc.logLen()')) === n0 + 1, `${n0} -> ${await ev(cdp, '__lrc.logLen()')}`)

  ok = await armPlayback(cdp, 13000)
  assert(checks, 'AX.d 开始播放', ok, '')
  const p = await stripPoint(cdp)
  await wheelAt(cdp, p.x, p.y, 0, -100, MOD.ctrl)
  await sleep(60)
  assert(checks, 'AX.d 缩放不暂停', (await ev(cdp, '__lrc.isPlaying()')) === true, '')
}

/* ------------- AY~BB：音量滚轮 / 网格吸附 / 辅助线 / 设置面板 验收基础设施 ------------- */

/** 浮点近似相等。 */
function closeTo(a, b, t = 1e-6) {
  return typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= t
}

/** 只开网格吸附（隔离播放头 / 其他行时间戳两个目标）。 */
const SNAP_GRID_ONLY = { snapEnabled: true, snapToPlayhead: false, snapToLineTimes: false, snapToGrid: true }
/** 只吸「其他行时间戳」。 */
const SNAP_LINE_ONLY = { snapEnabled: true, snapToPlayhead: false, snapToLineTimes: true, snapToGrid: false }
/** 总开关关掉、但分目标网格仍显式 true（验证总开关优先）。 */
const SNAP_OFF_GRID_ON = { snapEnabled: false, snapToPlayhead: false, snapToLineTimes: false, snapToGrid: true }

/** 音量控件中心点（原生 wheel 需落在 label 内才会被监听器收到）。 */
async function volumePoint(cdp) {
  const r = await ev(cdp, '__lrc.volumeControlRect()')
  if (!r || !(r.width > 0)) throw new Error('no volume control')
  return { x: Math.round(r.x), y: Math.round(r.y) }
}

/**
 * 吸附用例前置：清空持久化 → 重载（拿干净默认）→ 导入音频（durationMs>0，
 * 否则 setView 的起点会被夹到 0）→ 应用吸附设置 → 绝对设定视口。
 * 返回运行时现算的 pixelsPerMs（P）/ 视口宽（W）/ 实际起点。
 */
async function setupSnapCase(cdp, patch, startMs, visibleMs) {
  await ev(cdp, `localStorage.removeItem('lrc-editor:lrc-editor/settings')`)
  await reset(cdp)
  await setupAudio(cdp)
  if (patch) await ev(cdp, `__lrc.updateSettings(${J(patch)})`)
  await sleep(60)
  await setView(cdp, startMs, visibleMs)
  const info = await ev(cdp, '__lrc.viewInfo()')
  return { P: info.pixelsPerMs, W: info.viewportWidthPx, startMs: info.startMs }
}

/** 默认设置（吸附四项 = T/T/T/F，网格关）+ 音频 + 视口。 */
async function setupSnapDefault(cdp, startMs, visibleMs) {
  return setupSnapCase(cdp, null, startMs, visibleMs)
}

/** 打开设置面板（先清空持久化后重载，确保默认值 + 面板初始关闭）。 */
async function ensureSettings(cdp) {
  await ev(cdp, `localStorage.removeItem('lrc-editor:lrc-editor/settings')`)
  await reset(cdp)
  const opened = await ev(cdp, '__lrc.openSettings()')
  await sleep(80)
  return opened
}

/**
 * 按控件类型设置某一项：checkbox（click 到目标态）/ select（原型 setter + change）/
 * number / text（原型 setter + input）。返回控件当前值。
 */
async function setSettingsControl(cdp, id, value) {
  return ev(
    cdp,
    `(function(){
      var item = document.querySelector('[data-settings-item="${id}"]');
      if (!item) return 'no-item';
      var cb = item.querySelector('input[type="checkbox"]');
      if (cb) { if (cb.checked !== (${J(value)} === true)) cb.click(); return cb.checked; }
      var sel = item.querySelector('select');
      if (sel) {
        var setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(sel, ${J(String(value))});
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return sel.value;
      }
      var num = item.querySelector('input[type="number"]');
      if (num) { __lrc._setNativeValue(num, ${J(String(value))}); return num.value; }
      var txt = item.querySelector('input[type="text"]');
      if (txt) { __lrc._setNativeValue(txt, ${J(String(value))}); return txt.value; }
      return 'no-control';
    })()`,
  )
}

// AY：音量滚轮（同向累加 / 反向清零 / 跨事件保留余数 / 边界 clamp）
async function testAY(cdp, checks) {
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

// AZ：网格吸附（仅网格贴合 / 超阈值不吸 / 总开关优先 / 视窗越界裁剪）
async function testAZ(cdp, checks) {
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

// BA：吸附对齐辅助线（命中显示对齐 / 未命中隐藏 / 高度=轨道高）
async function testBA(cdp, checks) {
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

// BB：设置面板（固定搜索框 / 滚动内容 / 固定 footer / 过滤 / 吸附四项 / 既有项回归）
// 项集合的单一期望来源在此：按 SettingsMenu 的 SECTIONS 渲染顺序枚举（搜索清空时全部可见）。
// 比较用「排序后集合相等」（顺序不敏感），失败时 detail 打出多出/缺少的 id。
const SETTINGS_ALL_ITEM_IDS = [
  'bilingualEnabled', 'bilingualSeparator', 'primaryLanguage', 'mergeToleranceMs', 'metadataPrefixMode',
  'closeDialogOnBackdropClick', 'confirmMajorChange',
  'timestampPrecisionMs',
  'followResumeMode', 'pauseAudioOnPan', 'pauseAudioOnSeek',
  'snapEnabled', 'snapToPlayhead', 'snapToLineTimes', 'snapToGrid',
]
async function testBB(cdp, checks) {
  await ensureSettings(cdp)

  // a：面板定高 + 搜索框不随内容滚动 + footer 贴底
  const panel = await ev(cdp, '__lrc.settingsPanelRect()')
  assert(checks, 'BB.a 面板高=420', !!panel && Math.abs(panel.height - 420) <= 2, `h=${panel && panel.height}`)
  const searchTop0 = (await ev(cdp, '__lrc.settingsSearchRect()')).top
  const scrolled = await ev(cdp, '__lrc.settingsScrollSet(200)')
  await sleep(40)
  const searchTop1 = (await ev(cdp, '__lrc.settingsSearchRect()')).top
  assert(checks, 'BB.a 内容区可滚动', typeof scrolled === 'number' && scrolled > 0, String(scrolled))
  assert(checks, 'BB.a 搜索框不随滚动移动', Math.abs(searchTop1 - searchTop0) <= 0.5, `${searchTop0} -> ${searchTop1}`)
  const footer = await ev(cdp, '__lrc.settingsFooterRect()')
  assert(checks, 'BB.a footer 贴面板底', !!footer && !!panel && Math.abs(footer.bottom - panel.bottom) <= 2, `f=${footer && footer.bottom} p=${panel && panel.bottom}`)

  // b：过滤（段标题命中 / 项命中 / 清空）
  await ev(cdp, `__lrc.settingsSearchSet('界面')`); await sleep(40)
  let secs = await ev(cdp, '__lrc.settingsVisibleSections()')
  assert(checks, 'BB.b 「界面」段=[ui]', eq(secs, ['ui']), J(secs))
  let items = await ev(cdp, '__lrc.settingsVisibleItems()')
  assert(checks, 'BB.b 「界面」项=2', eq(items, ['closeDialogOnBackdropClick', 'confirmMajorChange']), J(items))
  await ev(cdp, `__lrc.settingsSearchSet('合并容差')`); await sleep(40)
  secs = await ev(cdp, '__lrc.settingsVisibleSections()')
  assert(checks, 'BB.b 「合并容差」段=[import]', eq(secs, ['import']), J(secs))
  items = await ev(cdp, '__lrc.settingsVisibleItems()')
  assert(checks, 'BB.b 「合并容差」项=[mergeToleranceMs]', eq(items, ['mergeToleranceMs']), J(items))
  await ev(cdp, `__lrc.settingsSearchSet('')`); await sleep(40)
  secs = await ev(cdp, '__lrc.settingsVisibleSections()')
  assert(checks, 'BB.b 清空段=5', eq(secs, ['import', 'ui', 'export', 'follow', 'snap']), J(secs))
  items = await ev(cdp, '__lrc.settingsVisibleItems()')
  const gotIds = [...items].sort()
  const expIds = [...SETTINGS_ALL_ITEM_IDS].sort()
  const extraIds = gotIds.filter((id) => expIds.indexOf(id) < 0)
  const missingIds = expIds.filter((id) => gotIds.indexOf(id) < 0)
  assert(checks, 'BB.b 清空项集合=期望 15 项', extraIds.length === 0 && missingIds.length === 0, `多=${J(extraIds)} 缺=${J(missingIds)}`)

  // c：空态
  await ev(cdp, `__lrc.settingsSearchSet('zzzqqq')`); await sleep(40)
  assert(checks, 'BB.c 无匹配空态', (await ev(cdp, '__lrc.settingsEmpty()')) === true, '')
  await ev(cdp, `__lrc.settingsSearchSet('')`); await sleep(40)

  // d：吸附四项默认 / 持久化 / 非法回退 / 总开关置灰 / 恢复默认
  const d0 = await ev(cdp, '__lrc.settings()')
  const four0 = [d0.snapEnabled, d0.snapToPlayhead, d0.snapToLineTimes, d0.snapToGrid]
  assert(checks, 'BB.d 默认吸附 [T,T,T,F]', eq(four0, [true, true, true, false]), J(four0))
  await ev(cdp, `__lrc.updateSettings({ snapEnabled: false, snapToPlayhead: false, snapToLineTimes: false, snapToGrid: true })`)
  await sleep(400)
  const raw = await ev(cdp, '__lrc.storedSettingsRaw()')
  assert(checks, 'BB.d 写盘四 key', typeof raw === 'string' && raw.indexOf('"snapEnabled":false') >= 0 && raw.indexOf('"snapToPlayhead":false') >= 0 && raw.indexOf('"snapToLineTimes":false') >= 0 && raw.indexOf('"snapToGrid":true') >= 0, String(raw).slice(0, 260))
  const bad = await ev(cdp, `__lrc.hydrateSettings({ snapEnabled: 'yes', snapToPlayhead: 1, snapToLineTimes: null, snapToGrid: 'x' })`)
  const fourBad = [bad.snapEnabled, bad.snapToPlayhead, bad.snapToLineTimes, bad.snapToGrid]
  assert(checks, 'BB.d 非法吸附回退 [T,T,T,F]', eq(fourBad, [true, true, true, false]), J(fourBad))
  await ev(cdp, `__lrc.updateSettings({ snapEnabled: false })`); await sleep(60)
  const dis = [await ev(cdp, `__lrc.settingsItemDisabled('snapToPlayhead')`), await ev(cdp, `__lrc.settingsItemDisabled('snapToLineTimes')`), await ev(cdp, `__lrc.settingsItemDisabled('snapToGrid')`)]
  assert(checks, 'BB.d 总开关关 → 三子项 disabled', eq(dis, [true, true, true]), J(dis))
  assert(checks, 'BB.d 恢复默认在 footer', (await ev(cdp, '__lrc.settingsResetInFooter()')) === true, '')
  await ev(cdp, '__lrc.clickSettingsReset()'); await sleep(80)
  const d1 = await ev(cdp, '__lrc.settings()')
  const four1 = [d1.snapEnabled, d1.snapToPlayhead, d1.snapToLineTimes, d1.snapToGrid]
  assert(checks, 'BB.d 恢复默认 → 四项 [T,T,T,F]', eq(four1, [true, true, true, false]), J(four1))

  // e：既有 11 项 DOM 驱动回归（改值 → 落盘 → 重载保持）
  const target = {
    bilingualEnabled: false,
    bilingualSeparator: '/',
    primaryLanguage: 'ja',
    mergeToleranceMs: 120,
    metadataPrefixMode: 'meta+line',
    closeDialogOnBackdropClick: true,
    confirmMajorChange: false,
    timestampPrecisionMs: 10,
    followResumeMode: 'pause',
    pauseAudioOnPan: false,
    pauseAudioOnSeek: false,
  }
  for (const [id, value] of Object.entries(target)) {
    await setSettingsControl(cdp, id, value)
    await sleep(40)
  }
  await sleep(500)
  const raw2 = await ev(cdp, '__lrc.storedSettingsRaw()')
  for (const [id, value] of Object.entries(target)) {
    const token = `"${id}":${JSON.stringify(value)}`
    assert(checks, `BB.e 写盘 ${id}`, typeof raw2 === 'string' && raw2.indexOf(token) >= 0, `${token} @ ${String(raw2).slice(0, 240)}`)
  }
  await reset(cdp)
  await sleep(250)
  const back = await ev(cdp, '__lrc.settings()')
  for (const [id, value] of Object.entries(target)) {
    assert(checks, `BB.e 重载保持 ${id}`, eq(back[id], value), `${J(back[id])} vs ${J(value)}`)
  }

  // f/g/h：元数据前缀三态的界面可达性（BB.e 的 reset 已关面板，这里重新打开，不清存储）
  await ev(cdp, '__lrc.openSettings()'); await sleep(80)
  await ev(cdp, `__lrc.settingsSearchSet('前缀')`); await sleep(40)
  const prefixItems = await ev(cdp, '__lrc.settingsVisibleItems()')
  assert(checks, 'BB.f 搜索「前缀」→ 命中 metadataPrefixMode', Array.isArray(prefixItems) && prefixItems.indexOf('metadataPrefixMode') >= 0, J(prefixItems))
  const opts = await ev(cdp, `__lrc.settingsSelectOptions('metadataPrefixMode')`)
  const optValues = (opts || []).map((o) => o.value)
  const optLabels = (opts || []).map((o) => o.label)
  assert(checks, 'BB.g 三态 option 值', eq(optValues, ['off', 'meta', 'meta+line']), J(optValues))
  assert(checks, 'BB.h 三态 option 文案', eq(optLabels, ['关', '仅元数据', '元数据 + 保留歌词行']), J(optLabels))
  await ev(cdp, `__lrc.settingsSearchSet('')`); await sleep(40)
}

// BC：元数据前缀 mode 的旧值迁移（boot 读盘路径 + store 白名单路径）
async function testBC(cdp, checks) {
  const KEY = 'lrc-editor:lrc-editor/settings'
  // boot 路径：写旧形状 → 重载 → App 启动读盘走 normalizeSettings 迁移
  const seedAndReset = async (raw) => {
    await ev(cdp, `localStorage.setItem(${J(KEY)}, ${J(JSON.stringify(raw))})`)
    await reset(cdp)
  }

  // a：旧 true → meta（boot 读盘迁移）
  await seedAndReset({ metadataPrefixEnabled: true })
  const a1 = await ev(cdp, '__lrc.settings()')
  assert(checks, 'BC.a1 旧 true → meta', a1.metadataPrefixMode === 'meta', String(a1.metadataPrefixMode))
  // a2/a3：惰性写回发生在 React effect，落盘有时序 → 有界轮询（等新键出现，~1.5s 超时）
  let raw = null
  for (let i = 0; i < 30; i += 1) {
    raw = await ev(cdp, '__lrc.storedSettingsRaw()')
    if (typeof raw === 'string' && raw.indexOf('"metadataPrefixMode":"meta"') >= 0) break
    await sleep(50)
  }
  assert(checks, 'BC.a2 惰性写回 → meta', typeof raw === 'string' && raw.indexOf('"metadataPrefixMode":"meta"') >= 0, String(raw).slice(0, 240))
  assert(checks, 'BC.a3 旧键写回后消失', typeof raw === 'string' && raw.indexOf('metadataPrefixEnabled') < 0, String(raw).slice(0, 240))

  // b：旧 false → off（boot 读盘迁移）
  await seedAndReset({ metadataPrefixEnabled: false })
  const b = await ev(cdp, '__lrc.settings()')
  assert(checks, 'BC.b 旧 false → off', b.metadataPrefixMode === 'off', String(b.metadataPrefixMode))

  // c：旧键缺失 → off（boot 读盘迁移）
  await seedAndReset({})
  const c = await ev(cdp, '__lrc.settings()')
  assert(checks, 'BC.c 旧键缺失 → off', c.metadataPrefixMode === 'off', String(c.metadataPrefixMode))

  // d：store 路径 —— 非法新值 → off（白名单回退）
  const d = await ev(cdp, `__lrc.hydrateSettings({ metadataPrefixMode: '垃圾' })`)
  assert(checks, 'BC.d 非法新值 → off', d.metadataPrefixMode === 'off', J(d.metadataPrefixMode))

  // e：store 路径 —— 合法新值 meta+line 保留
  const e = await ev(cdp, `__lrc.hydrateSettings({ metadataPrefixMode: 'meta+line' })`)
  assert(checks, 'BC.e 合法新值 → meta+line', e.metadataPrefixMode === 'meta+line', J(e.metadataPrefixMode))

  // f：store 路径 —— 新旧并存，新字段优先
  const f = await ev(cdp, `__lrc.hydrateSettings({ metadataPrefixEnabled: true, metadataPrefixMode: 'off' })`)
  assert(checks, 'BC.f 新旧并存新字段优先 → off', f.metadataPrefixMode === 'off', J(f.metadataPrefixMode))
}

// BD. 字级清空导出 —— D4 链式向前继承：首字落行级 / 中间字落前一有效字 / 整行全清仍带标签 /
//     链头无行级时跳过该字标签但保留文本
async function testBD(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  const l0text = await ev(cdp, `__lrc.state().document.lines.find(function(l){return l.id===${J(l0)}}).text`)
  const lineTime = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  const w = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const w0 = w[0]
  const w1 = w[1]
  // 该行导出文本：行级前缀 + 字级标签，故用「去标签后按文本匹配」
  const rowOf = async () => exportRows(await ev(cdp, '__lrc.buildExport(1)')).find((s) => stripTags(s) === l0text)

  // ---------- Case B：清空首字（链头）→ 落行级时间戳 ----------
  await ev(cdp, `__lrc.absWord(${J(l0)}, 0, null)`)
  await sleep(40)
  const afterB = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  assert(checks, 'BD.B 清空首字后回放 [null,' + w1 + ']', eq(afterB, [null, w1]), J(afterB))
  let row = await rowOf()
  assert(checks, 'BD.0 现状证据：清空首字后该行导出字符串', true, J(row))
  assert(checks, 'BD.B 首字标签落行级 <' + fmt3(lineTime) + '>', typeof row === 'string' && row.indexOf('<' + fmt3(lineTime) + '>') >= 0, J(row))
  assert(checks, 'BD.B 次字标签仍为 <' + fmt3(w1) + '>', typeof row === 'string' && row.indexOf('<' + fmt3(w1) + '>') >= 0, J(row))
  assert(checks, 'BD.B 行级标签仍在 [' + fmt3(lineTime) + ']', typeof row === 'string' && row.startsWith('[' + fmt3(lineTime) + ']'), J(row))

  // ---------- Case A：恢复首字、清空次字 → 继承前一个有效字 ----------
  await ev(cdp, `__lrc.absWord(${J(l0)}, 0, ${w0})`)
  await sleep(40)
  await ev(cdp, `__lrc.absWord(${J(l0)}, 1, null)`)
  await sleep(40)
  const afterA = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  assert(checks, 'BD.A 清空次字后回放 [' + w0 + ',null]', eq(afterA, [w0, null]), J(afterA))
  row = await rowOf()
  assert(checks, 'BD.A 次字标签继承前一有效字 <' + fmt3(w0) + '>', typeof row === 'string' && row.indexOf('<' + fmt3(w0) + '>') >= 0, J(row))
  assert(checks, 'BD.A 原次字时间不复活（无 <' + fmt3(w1) + '>）', typeof row === 'string' && row.indexOf('<' + fmt3(w1) + '>') < 0, J(row))

  // ---------- Case C：整行字级全清 + 有行级 → 每字落行级、仍带标签 ----------
  await ev(cdp, `__lrc.absWord(${J(l0)}, 0, null)`)
  await sleep(40)
  const afterC = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  assert(checks, 'BD.C 整行字级全清回放 [null,null]', eq(afterC, [null, null]), J(afterC))
  row = await rowOf()
  const tags = typeof row === 'string' ? (row.match(/<[^>]+>/g) || []) : []
  assert(checks, 'BD.C 仍写 2 个字级标签（不退纯文本）', tags.length === 2, J(tags))
  assert(checks, 'BD.C 两字均落行级 <' + fmt3(lineTime) + '>', tags.length === 2 && tags.every((t) => t === '<' + fmt3(lineTime) + '>'), J(tags))

  // ---------- Case D：链头连行级也没有（撤销行级）→ 跳过该字标签、保留文本 ----------
  await ev(cdp, `__lrc.absWord(${J(l0)}, 1, ${w1})`)
  await sleep(40)
  const undone = await ev(cdp, `__lrc.undoLineStamp(${J(l0)})`)
  await sleep(60)
  assert(checks, 'BD.D 撤销行级成功', undone && undone.ok === true, J(undone))
  assert(checks, 'BD.D 行时间已空 []', eq(await ev(cdp, `__lrc.times(${J(l0)})`), []), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'BD.D 未进 clearedLineLines（撤销路径）', (await ev(cdp, `__lrc.state().replay.clearedLineLines.has(${J(l0)})`)) === false, 'cleared')
  row = await rowOf()
  assert(checks, 'BD.D 首字跳过标签：导出行不以 < 开头且保留文本', typeof row === 'string' && row.length > 0 && row[0] !== '<' && stripTags(row) === l0text, J(row))
  assert(checks, 'BD.D 次字标签仍在 <' + fmt3(w1) + '>', typeof row === 'string' && row.indexOf('<' + fmt3(w1) + '>') >= 0, J(row))
}

/* -------- BE：行首拖动（推土机）——热区改行首、拖动中字卡不动、松手推平被越过的字卡 -------- */

async function testBE(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const id = ids[0]
  // 本组只验纯推土机口径：关吸附，保证位移与期望值逐毫秒对应（吸附行为由 BL 组覆盖）
  await ev(cdp, '__lrc.updateSettings({ snapEnabled: false })')
  // 放大态（ppms ≥ WORD_CARD_PIXELS_PER_MS=0.3）才有 word 卡片与行首热区
  await ev(cdp, '__lrc.setView(11500, 2200)')
  await sleep(180)
  const view = await ev(cdp, '__lrc.viewInfo()')
  const ppms = view.pixelsPerMs
  assert(checks, 'BE.setup 放大态 ppms ≥ 0.3', ppms >= 0.3, `ppms=${ppms}`)

  const timesBefore = await ev(cdp, `__lrc.times(${J(id)})`)
  const wordsBefore = await ev(cdp, `__lrc.wordTimes(${J(id)})`)
  assert(checks, 'BE.setup 目标块只有一个行级时间戳', timesBefore.length === 1, J(timesBefore))
  assert(
    checks,
    'BE.setup 目标块带字级时间戳（word 卡片）',
    Array.isArray(wordsBefore) && wordsBefore.length === 2,
    J(wordsBefore),
  )
  const handleCount = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(id)});return b?b.querySelectorAll('[data-line-start-handle]').length:-1})()`,
  )
  assert(checks, 'BE.setup 单时间戳行渲染行首热区', handleCount === 1, String(handleCount))
  const innerCount = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(id)});return b?b.querySelectorAll('[data-word-inner]').length:-1})()`,
  )
  assert(checks, 'BE.setup word 内层定位容器存在', innerCount === 1, String(innerCount))

  // 起拖点必须既在块内、又命中 4px 热区（热区确实挂在块根里）
  const p = await ev(cdp, `__lrc.point(${J(id)}, -8)`)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  const hitId = await ev(cdp, `__lrc.elementAt(${x0}, ${y0})`)
  const hitHandle = await ev(
    cdp,
    `(function(){var el=document.elementFromPoint(${x0},${y0});return !!(el&&el.closest('[data-line-start-handle]'))})()`,
  )
  assert(checks, 'BE.setup 起拖点命中块本身', hitId === id, `hit=${hitId}`)
  assert(checks, 'BE.setup 起拖点命中行首热区', hitHandle === true, `(${x0},${y0})`)

  const rectBefore = await ev(cdp, `__lrc.rect(${J(id)})`)
  const chipLeftBefore = await ev(cdp, chipLeftExpr(id))
  const logBefore = await ev(cdp, '__lrc.logLen()')

  let mid = null
  await dragBlockEdge(cdp, id, 50, async () => {
    mid = {
      rect: await ev(cdp, `__lrc.rect(${J(id)})`),
      chipLeft: await ev(cdp, chipLeftExpr(id)),
      inner: await ev(cdp, wordInnerTransformExpr(id)),
      guide: await ev(
        cdp,
        `(function(){var g=document.querySelector('[data-snap-guide]');return g?{display:g.style.display,ms:g.dataset.snapMs}:null})()`,
      ),
      logLen: await ev(cdp, '__lrc.logLen()'),
      times: await ev(cdp, `__lrc.times(${J(id)})`),
    }
  })

  const rectAfter = await ev(cdp, `__lrc.rect(${J(id)})`)
  const timesAfter = await ev(cdp, `__lrc.times(${J(id)})`)
  const wordsAfter = await ev(cdp, `__lrc.wordTimes(${J(id)})`)
  const chipLeftAfter = await ev(cdp, chipLeftExpr(id))
  const innerAfter = await ev(cdp, wordInnerTransformExpr(id))
  const last = await ev(cdp, '__lrc.last()')
  const logAfter = await ev(cdp, '__lrc.logLen()')

  const expectedDeltaMs = Math.round(50 / ppms)
  const expectedStart = timesBefore[0] + expectedDeltaMs

  // BE.a 块左缘跟随指针；拖动中零 store 写入
  assert(
    checks,
    'BE.a 拖动中块左缘前移 ≈50px',
    mid !== null && Math.abs(mid.rect.left - rectBefore.left - 50) <= 2,
    `Δleft=${mid ? (mid.rect.left - rectBefore.left).toFixed(1) : 'n/a'}`,
  )
  assert(
    checks,
    'BE.a 拖动中零 store 写入',
    mid !== null && mid.logLen === logBefore && eq(mid.times, timesBefore),
    `logLen=${mid ? mid.logLen : 'n/a'}/${logBefore} times=${mid ? J(mid.times) : 'n/a'}`,
  )
  assert(
    checks,
    'BE.a 拖动中辅助线显示且落在行首',
    mid !== null && mid.guide !== null && mid.guide.display === 'block' &&
      Math.abs(Number(mid.guide.ms) - (timesBefore[0] + 50 / ppms)) <= 1,
    J(mid && mid.guide),
  )
  assert(
    checks,
    'BE.a 拖动中字卡屏上不动',
    mid !== null && Math.abs(mid.chipLeft - chipLeftBefore) <= 1,
    `Δchip=${mid ? (mid.chipLeft - chipLeftBefore).toFixed(2) : 'n/a'}`,
  )
  assert(
    checks,
    'BE.a 拖动中字卡由内层反向 transform 抵消',
    mid !== null && typeof mid.inner === 'string' && mid.inner.indexOf('translate3d(-50') === 0,
    J(mid && mid.inner),
  )
  assert(
    checks,
    'BE.a 松手后块左缘 ≈ 50px',
    Math.abs(rectAfter.left - rectBefore.left - 50) <= 2,
    `Δleft=${(rectAfter.left - rectBefore.left).toFixed(1)}`,
  )

  // BE.b 走 setLineStartWithPush：一条 absolute 同时写行级与被越过的字级（推土机）
  const pushedIndexes = wordsBefore
    .map((wordMs, index) => (wordMs !== null && wordMs < expectedStart ? index : -1))
    .filter((index) => index >= 0)
  const expectedWords = wordsBefore.map((wordMs, index) =>
    pushedIndexes.indexOf(index) >= 0 ? expectedStart : wordMs,
  )
  assert(
    checks,
    'BE.b 松手后行首 = 原行首 + 位移毫秒',
    timesAfter.length === 1 && timesAfter[0] === expectedStart,
    `${J(timesAfter)} 期望 ${expectedStart}`,
  )
  assert(
    checks,
    'BE.b 推土机：被越过的字卡时间 = 新行首',
    pushedIndexes.length >= 1 && eq(wordsAfter, expectedWords),
    `${J(wordsBefore)} -> ${J(wordsAfter)} 期望 ${J(expectedWords)}`,
  )
  const chipOffsetBefore = chipLeftBefore - rectBefore.left
  const chipOffsetAfter = chipLeftAfter - rectAfter.left
  const expectedChipShiftPx =
    (wordsAfter[0] - timesAfter[0] - (wordsBefore[0] - timesBefore[0])) * ppms
  assert(
    checks,
    'BE.b 首张字卡在块内偏移跟随推平后的时间',
    Math.abs(chipOffsetAfter - chipOffsetBefore - expectedChipShiftPx) <= 1.5,
    `Δoffset=${(chipOffsetAfter - chipOffsetBefore).toFixed(2)} 期望 ${expectedChipShiftPx.toFixed(2)}`,
  )
  assert(checks, 'BE.b 松手后内层 transform 已清理', innerAfter === '', J(innerAfter))
  assert(checks, 'BE.b 日志恰好 +1', logAfter === logBefore + 1, `${logBefore} -> ${logAfter}`)
  assert(checks, 'BE.b kind=manual-timestamp', last.kind === 'manual-timestamp', last.kind)
  const delta = last.delta
  const absValues = delta !== undefined && delta.mode === 'absolute' ? delta.values : null
  assert(checks, 'BE.b delta.mode=absolute', absValues !== null, J(delta))
  assert(
    checks,
    'BE.b values = 行级 + 被推平的每个字级',
    absValues !== null && absValues.length === pushedIndexes.length + 1 &&
      absValues[0].lineId === id && absValues[0].wordIndex === null &&
      absValues[0].timeMs === expectedStart &&
      pushedIndexes.every((wordIndex, offset) =>
        absValues[offset + 1].lineId === id &&
        absValues[offset + 1].wordIndex === wordIndex &&
        absValues[offset + 1].timeMs === expectedStart,
      ),
    J(absValues),
  )

  // BE.c 阈值内拖动 = 点击：零日志、块回原位
  await dragBlockEdge(cdp, id, 1)
  const logAfterClick = await ev(cdp, '__lrc.logLen()')
  const rectAfterClick = await ev(cdp, `__lrc.rect(${J(id)})`)
  assert(checks, 'BE.c 阈值内拖动零日志', logAfterClick === logAfter, `${logAfter} -> ${logAfterClick}`)
  assert(
    checks,
    'BE.c 阈值内拖动后块回原位',
    Math.abs(rectAfterClick.left - rectAfter.left) <= 1,
    `Δleft=${(rectAfterClick.left - rectAfter.left).toFixed(2)}`,
  )

  // 恢复吸附（设置跨组持久化，不能留给后续组）
  await ev(cdp, '__lrc.updateSettings({ snapEnabled: true })')
}

/* -------- BF：保存前确认（清行级 / 改正文 / 双后果聚合成一个框 / 无字级不弹） -------- */

/** 主文本框写入（React 受控：原生 setter + input 事件）。 */
async function setPrimaryText(cdp, value) {
  return ev(
    cdp,
    `__lrc._setNativeValue(document.querySelector('[role="dialog"] [data-primary-text]'), ${J(value)})`,
  )
}

/** 确认框里的后果文案（li / 单条 p 的文本数组）。 */
async function confirmTexts(cdp) {
  return ev(
    cdp,
    `Array.from(document.querySelectorAll('[data-confirm-dialog] li, [data-confirm-dialog] p')).map(function (el) { return (el.textContent || '').trim(); })`,
  )
}

async function testBF(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids

  // a. 清行级 → 保存：弹确认；取消 → 数据一概不变；再保存 → 确认 → 落盘
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  const n0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  assert(checks, 'BF.a 清行级保存 → 弹确认框', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  assert(checks, 'BF.a 弹确认时零落盘', (await ev(cdp, '__lrc.logLen()')) === n0, `${n0}`)

  // 任务书原文写「点取消 → confirmOpen 仍为真」，与清单「取消即 setConfirmOpen(false)」冲突；
  // 按取消语义断言：确认框关闭、行编辑弹窗仍在、数据未变，可再次点保存重新弹框。
  await ev(cdp, '__lrc.clickConfirmCancel()')
  await sleep(60)
  assert(checks, 'BF.a 取消后确认框关闭', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(checks, 'BF.a 取消后行编辑弹窗仍在', (await ev(cdp, '__lrc.dialogOpen()')) === true, 'dialog')
  assert(checks, 'BF.a 取消后零落盘', (await ev(cdp, '__lrc.logLen()')) === n0, `${n0}`)
  assert(checks, 'BF.a 取消后行级仍 [12120]', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'BF.a 取消后字级仍 [12008,13600]', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))

  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  assert(checks, 'BF.a 再点保存仍弹确认', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)
  assert(checks, 'BF.a 确认后日志 +1', (await ev(cdp, '__lrc.logLen()')) === n0 + 1, `${n0}`)
  assert(checks, 'BF.a 行级已清空 []', eq(await ev(cdp, `__lrc.times(${J(l0)})`), []), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'BF.a 字级时间全 null', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [null, null]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))
  await openLineSheet(cdp, 0)
  assert(checks, 'BF.a 切分槽位保留（2 个字级输入框）', (await ev(cdp, '__lrc.wordInputCount()')) === 2, String(await ev(cdp, '__lrc.wordInputCount()')))
  await ev(cdp, '__lrc.closeDialog()')

  // a 的清空已落盘（字级全 null），b/c 需要「有字级时间」的前置：
  // 撤销一步复原行级与字级，避免用例之间互相污染（确认判据是 words.some(initialMs !== null)）
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(60)
  assert(
    checks,
    'BF.b 前置：撤销 a 的清空后字级复原 [12008,13600]',
    eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]),
    J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)),
  )

  // b. 改正文 → 输入瞬间即弹文本确认；取消 → 输入框回原文、零落盘、字级不变
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  const nB = await ev(cdp, '__lrc.logLen()')
  const textB0 = await ev(cdp, '__lrc.primaryTextValue()')
  const textB = '夜色渐深 风穿过长街（改）'
  await setPrimaryText(cdp, textB)
  await sleep(60)
  assert(checks, 'BF.b 输入瞬间即弹文本确认', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  assert(
    checks,
    'BF.b 确认弹出时输入框仍是原文（确认前不写入）',
    (await ev(cdp, '__lrc.primaryTextValue()')) === textB0,
    J(await ev(cdp, '__lrc.primaryTextValue()')),
  )
  const itemsB = await confirmTexts(cdp)
  assert(checks, 'BF.b 单后果只一条文案', itemsB.length === 1, J(itemsB))
  assert(checks, 'BF.b 文案为「修改正文」', itemsB.length === 1 && itemsB[0].indexOf('修改正文') >= 0, J(itemsB))

  await ev(cdp, '__lrc.clickConfirmCancel()')
  await sleep(60)
  assert(checks, 'BF.b 取消后确认框关闭', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(
    checks,
    'BF.b 取消后输入框回到原文',
    (await ev(cdp, '__lrc.primaryTextValue()')) === textB0,
    J(await ev(cdp, '__lrc.primaryTextValue()')),
  )
  assert(checks, 'BF.b 取消后零落盘', (await ev(cdp, '__lrc.logLen()')) === nB, `${nB}`)
  assert(
    checks,
    'BF.b 取消后字级不变 [12008,13600]',
    eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]),
    J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)),
  )

  // c. 改正文 → 确认 → 文本生效；本会话再改不再弹（连续两次输入，第二次直接生效）
  const textC1 = '夜色渐深 风穿过长街（改一）'
  await setPrimaryText(cdp, textC1)
  await sleep(60)
  assert(checks, 'BF.c 再次输入重新弹确认', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)
  assert(checks, 'BF.c 确认后确认框关闭', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(
    checks,
    'BF.c 确认后正文生效',
    (await ev(cdp, '__lrc.primaryTextValue()')) === textC1,
    J(await ev(cdp, '__lrc.primaryTextValue()')),
  )
  const textC2 = '夜色渐深 风穿过长街（改二）'
  await setPrimaryText(cdp, textC2)
  await sleep(60)
  assert(checks, 'BF.c 本会话第二次改正文不再弹', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(
    checks,
    'BF.c 第二次输入直接生效',
    (await ev(cdp, '__lrc.primaryTextValue()')) === textC2,
    J(await ev(cdp, '__lrc.primaryTextValue()')),
  )
  assert(checks, 'BF.c 未保存 → 零落盘', (await ev(cdp, '__lrc.logLen()')) === nB, `${nB}`)
  await ev(cdp, '__lrc.closeDialog()')

  // d. 改正文但该行无字级时间（l1）→ 输入不弹，保存直接落盘
  await clickBlock(cdp, l1)
  await openLineSheet(cdp, 1)
  const nD = await ev(cdp, '__lrc.logLen()')
  const textD = '我把名字写在车窗上（改）'
  await setPrimaryText(cdp, textD)
  await sleep(60)
  assert(checks, 'BF.d 无字级时间 → 输入不弹', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(
    checks,
    'BF.d 文本直接生效',
    (await ev(cdp, '__lrc.primaryTextValue()')) === textD,
    J(await ev(cdp, '__lrc.primaryTextValue()')),
  )
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  assert(checks, 'BF.d 保存不弹确认', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(checks, 'BF.d 直接落盘 +1', (await ev(cdp, '__lrc.logLen()')) === nD + 1, `${nD}`)
  const rowsD = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'BF.d 正文已更新', rowsD.some((s) => stripTags(s) === textD), J(rowsD))

  // e. 有切分草案 + 清行级 → 保存：行级确认文案追加「切分草案将无法落盘」
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  assert(checks, 'BF.e 切分入口可点（有锚点）', (await ev(cdp, '__lrc.clickCutEntry()')) === true, 'cut')
  await sleep(60)
  assert(checks, 'BF.e 切分弹窗已开', (await ev(cdp, '__lrc.cutDialogOpen()')) === true, 'cut')
  await ev(cdp, '__lrc.clickFirstSeam()')
  await sleep(30)
  await ev(cdp, '__lrc.clickCutOk()')
  await sleep(60)
  assert(
    checks,
    'BF.e 草案已生成（2 块）',
    (await ev(cdp, '__lrc.cutDraftRows()')) === 2,
    String(await ev(cdp, '__lrc.cutDraftRows()')),
  )
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  const nE = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  assert(checks, 'BF.e 清行级保存 → 弹行级确认', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  assert(checks, 'BF.e 弹确认时零落盘', (await ev(cdp, '__lrc.logLen()')) === nE, `${nE}`)
  const itemsE = await confirmTexts(cdp)
  assert(
    checks,
    'BF.e 文案含「清空行级」',
    itemsE.some((s) => s.indexOf('清空行级') >= 0),
    J(itemsE),
  )
  assert(
    checks,
    'BF.e 文案含「切分草案…无法落盘」缺口说明',
    itemsE.some((s) => s.indexOf('切分草案') >= 0 && s.indexOf('无法落盘') >= 0),
    J(itemsE),
  )
  await ev(cdp, '__lrc.clickConfirmCancel()')
  await sleep(60)
  assert(checks, 'BF.e 取消后确认框关闭', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  await ev(cdp, '__lrc.closeDialog()')
}

/* ---------------- BG：弹窗内勾选「以后用 toast 提示」 ---------------- */
async function testBG(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  // 前置：确保初始为「弹窗」形态（组间不重置 settings，只在本组内自查）
  await ev(cdp, '__lrc.updateSettings({ confirmClearLineTime: true })')

  // a. 清行级 → 保存 → 弹确认 → 勾选 → 确认 → 设置落为 false，本次保存照常执行
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  await ev(cdp, '__lrc.clickConfirmDontAsk()')
  await sleep(30)
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)
  const afterA = await ev(cdp, '__lrc.settings().confirmClearLineTime')
  assert(checks, 'BG.a 勾选确认后 confirmClearLineTime = false', afterA === false, J(afterA))

  // b. 撤销复原出「可再次触发后果」的前置；再清行级 → 保存：不弹窗、只 toast
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(60)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  const noConfirm = await ev(cdp, '__lrc.confirmOpen()')
  const toast = await ev(cdp, '__lrc.toastText()')
  assert(
    checks,
    'BG.b 降级后不再弹窗，toast 含「已清空行级时间」',
    noConfirm === false && typeof toast === 'string' && toast.indexOf('已清空行级时间') >= 0,
    J({ noConfirm, toast }),
  )

  // c. 复位，供后续组使用（组间不重置 settings）
  await ev(cdp, '__lrc.updateSettings({ confirmClearLineTime: true })')
  const afterC = await ev(cdp, '__lrc.settings().confirmClearLineTime')
  assert(checks, 'BG.c 复位后 confirmClearLineTime = true', afterC === true, J(afterC))
}

/* ---------------- BH：全局 Tab 焦点循环（useDialogFocusTrap） ---------------- */
async function testBH(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  // 前置：确保「清空行级时间」为弹窗形态（组间不重置 settings）
  await ev(cdp, '__lrc.updateSettings({ confirmClearLineTime: true })')

  // a. 行编辑弹窗：连按 Tab（可聚焦数 + 2）始终留在同一 dialog
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  const countA = await ev(cdp, '__lrc.topDialogFocusableCount()')
  assert(checks, 'BH.a 行操作弹窗可聚焦元素 > 0', typeof countA === 'number' && countA > 0, J(countA))
  let escapeA = ''
  for (let i = 0; i < countA + 2; i++) {
    await pressTab(cdp, false)
    const info = await ev(cdp, '__lrc.activeInfo()')
    if (!info.inside || info.dialogLabel !== '行操作') {
      escapeA = `step ${i + 1}: ${J(info)}`
      break
    }
  }
  assert(checks, 'BH.a 连按 Tab 焦点始终在行操作弹窗内', escapeA === '', escapeA || `${countA + 2} 步`)

  // b. 首尾回环：末 → Tab → 首；首 → Shift+Tab → 末
  const edgesB = await ev(cdp, '__lrc.dialogEdgeSignatures()')
  await ev(cdp, `__lrc.focusDialogEdge('last')`)
  await pressTab(cdp, false)
  const wrapB = await ev(cdp, '__lrc.activeSignature()')
  assert(checks, 'BH.b 末元素 Tab 回到首元素', wrapB === edgesB.first, J({ wrapB, first: edgesB.first }))
  await ev(cdp, `__lrc.focusDialogEdge('first')`)
  await pressTab(cdp, true)
  const backB = await ev(cdp, '__lrc.activeSignature()')
  assert(checks, 'BH.b 首元素 Shift+Tab 回到末元素', backB === edgesB.last, J({ backB, last: edgesB.last }))
  await ev(cdp, '__lrc.closeDialog()')
  await sleep(60)

  // c. TextImportDialog：textarea 参与回环（本轮缺陷锁）
  // 顶栏已改为纯图标 + 二级下拉，入口按 data-* 契约点两次
  const openedC = await ev(
    cdp,
    `(function(){var b=document.querySelector('[data-topbar-import]');if(b===null)return false;b.click();return true})()`,
  )
  await sleep(80)
  const menuC = await ev(
    cdp,
    `(function(){var b=document.querySelector('[data-import-manual]');if(b===null)return false;b.click();return true})()`,
  )
  await sleep(80)
  const openC = await ev(cdp, `!!document.querySelector('[role="dialog"][aria-label="手动输入歌词"]')`)
  assert(
    checks,
    'BH.c 手动输入弹窗已打开',
    openedC === true && menuC === true && openC === true,
    J({ openedC, menuC, openC }),
  )
  const beforeC = await ev(cdp, '__lrc.activeInfo()')
  assert(checks, 'BH.c 打开时焦点在 textarea', beforeC.tag === 'textarea', J(beforeC))
  await pressTab(cdp, true)
  const afterC = await ev(cdp, '__lrc.activeInfo()')
  assert(
    checks,
    'BH.c textarea 上 Shift+Tab 不逃出弹窗',
    afterC.inside === true && afterC.dialogLabel === '手动输入歌词',
    J(afterC),
  )
  const edgesC = await ev(cdp, '__lrc.dialogEdgeSignatures()')
  await ev(cdp, `__lrc.focusDialogEdge('last')`)
  await pressTab(cdp, false)
  const wrapC = await ev(cdp, '__lrc.activeSignature()')
  assert(
    checks,
    'BH.c 末元素 Tab 回到 textarea（textarea 参与回环）',
    wrapC === edgesC.first && typeof edgesC.first === 'string' && edgesC.first.indexOf('textarea') === 0,
    J({ wrapC, first: edgesC.first }),
  )
  await ev(cdp, `__lrc.clickTopDialogButton('取消')`)
  await sleep(60)
  assert(checks, 'BH.c 取消后手动输入弹窗关闭', (await ev(cdp, `!document.querySelector('[role="dialog"][aria-label="手动输入歌词"]')`)) === true, 'closed')

  // d. 双开「行编辑 + 切分字块」：Tab 只在切分弹窗内
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  assert(checks, 'BH.d 切分入口可点', (await ev(cdp, '__lrc.clickCutEntry()')) === true, 'cut')
  await sleep(80)
  const countD = await ev(cdp, '__lrc.topDialogFocusableCount()')
  let escapeD = ''
  for (let i = 0; i < countD + 2; i++) {
    await pressTab(cdp, false)
    const info = await ev(cdp, '__lrc.activeInfo()')
    if (!info.inside || info.dialogLabel !== '切分字块') {
      escapeD = `step ${i + 1}: ${J(info)}`
      break
    }
  }
  assert(
    checks,
    'BH.d 双开时 Tab 只在切分弹窗内循环',
    countD > 0 && escapeD === '',
    escapeD || `${countD} 个可聚焦元素`,
  )
  await ev(cdp, `__lrc.clickTopDialogButton('取消')`)
  await sleep(60)
  await ev(cdp, '__lrc.closeDialog()')
  await sleep(60)

  // e. 双开「行编辑 + 保存前确认」：Tab 只在确认框内
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(80)
  assert(checks, 'BH.e 保存前确认框已开', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  const countE = await ev(cdp, '__lrc.topDialogFocusableCount()')
  let escapeE = ''
  for (let i = 0; i < countE + 2; i++) {
    await pressTab(cdp, false)
    const info = await ev(cdp, '__lrc.activeInfo()')
    if (!info.inConfirm) {
      escapeE = `step ${i + 1}: ${J(info)}`
      break
    }
  }
  assert(
    checks,
    'BH.e 双开时 Tab 只在确认框内循环',
    countE > 0 && escapeE === '',
    escapeE || `${countE} 个可聚焦元素`,
  )
  await ev(cdp, '__lrc.clickConfirmCancel()')
  await sleep(60)
  await ev(cdp, '__lrc.closeDialog()')
  await ev(cdp, '__lrc.updateSettings({ confirmClearLineTime: true })')
}

/**
 * BI：字级空格打轴（文本流游标）。
 *
 * 底层只有一套游标逻辑，与缩放 / 卡片形态无关；本组同时覆盖
 * 「未打轴行首字联动行级」「末字换行」「上下键按字跳」「缩小态高亮与按键」。
 */
async function testBI(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids

  // ---------- BI.a：清空行级时间后按空格 → 行级 + word0 同一条日志 ----------
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
  await ev(cdp, '__lrc.store.getState().setPlayhead(13000)')
  const cursor0 = await ev(cdp, '__lrc.wordCursor()')
  assert(checks, 'BI.a 初始无字级游标', cursor0 === null, JSON.stringify(cursor0))

  const logBefore = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'Space', ' ', 32)
  const logAfter = await ev(cdp, '__lrc.logLen()')
  const wordsA = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const timesA = await ev(cdp, `__lrc.times(${J(l0)})`)
  const lastA = await ev(cdp, '__lrc.last()')
  const cursorA = await ev(cdp, '__lrc.wordCursor()')
  const valuesA = lastA && lastA.delta ? lastA.delta.values : []
  assert(checks, 'BI.a 空格写 word0 时间', wordsA !== null && wordsA[0] === 13000, JSON.stringify(wordsA))
  assert(
    checks,
    'BI.a 未打轴行同时写入行级时间',
    timesA.length === 1 && timesA[0] === 13000,
    JSON.stringify(timesA),
  )
  assert(
    checks,
    'BI.a 一条 word-timestamp 含行级+字级两项',
    lastA !== null &&
      lastA.kind === 'word-timestamp' &&
      valuesA.length === 2 &&
      valuesA.some((v) => v.wordIndex === 0 && v.timeMs === 13000) &&
      valuesA.some((v) => v.wordIndex === null && v.timeMs === 13000),
    JSON.stringify({ kind: lastA && lastA.kind, values: valuesA }),
  )
  assert(
    checks,
    'BI.a 游标顺延到 1',
    cursorA !== null && cursorA.lineId === l0 && cursorA.wordIndex === 1,
    JSON.stringify(cursorA),
  )
  assert(checks, 'BI.a 只追加一条日志', logAfter === logBefore + 1, `${logBefore} → ${logAfter}`)

  // ---------- BI.a2：一步撤销把行级 + 首字一起回退（硬边界） ----------
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  const wordsUndo = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const timesUndo = await ev(cdp, `__lrc.times(${J(l0)})`)
  assert(
    checks,
    'BI.a 一步撤销回退行级 + 首字',
    wordsUndo !== null &&
      wordsUndo.length === 2 &&
      wordsUndo[0] === null &&
      wordsUndo[1] === null &&
      timesUndo.length === 0,
    JSON.stringify({ wordsUndo, timesUndo }),
  )
  // 复原到「行级已写、游标在 1」的状态，供 BI.b 续打
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l0)}, 0)`)
  await keyPress(cdp, 'Space', ' ', 32)

  // ---------- BI.b：再按空格 → word1；末字后游标清空并换行 ----------
  await ev(cdp, '__lrc.store.getState().setPlayhead(14000)')
  await keyPress(cdp, 'Space', ' ', 32)
  const wordsB = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const lastB = await ev(cdp, '__lrc.last()')
  const cursorB = await ev(cdp, '__lrc.wordCursor()')
  const selB = await ev(cdp, '__lrc.sel()')
  const valuesB = lastB && lastB.delta ? lastB.delta.values : []
  assert(checks, 'BI.b 再按空格写 word1', wordsB !== null && wordsB[1] === 14000, JSON.stringify(wordsB))
  assert(
    checks,
    'BI.b 末字只写字级一项（行级已存在）',
    lastB !== null && lastB.kind === 'word-timestamp' && valuesB.length === 1 && valuesB[0].wordIndex === 1,
    JSON.stringify({ kind: lastB && lastB.kind, values: valuesB }),
  )
  assert(
    checks,
    'BI.b 末字后游标清空、选中推进到下一可见行',
    cursorB === null && selB.activeLineId === l1,
    JSON.stringify({ cursorB, active: selB.activeLineId, l1 }),
  )

  // ---------- BI.c：上下键按字跳（含跨行回环） ----------
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l0)}, 0)`)
  await keyPress(cdp, 'ArrowDown', 'ArrowDown', 40)
  const c1 = await ev(cdp, '__lrc.wordCursor()')
  const s1 = await ev(cdp, '__lrc.sel()')
  const stripCursor = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l0)});return b?b.querySelectorAll('[data-word-strip][data-word-cursor]').length:-1})()`,
  )
  assert(
    checks,
    'BI.c 向下键在本行字间推进',
    c1 !== null && c1.lineId === l0 && c1.wordIndex === 1 && s1.activeLineId === l0,
    JSON.stringify({ c1, active: s1.activeLineId }),
  )
  assert(checks, 'BI.c 游标字在行模式（缩小态）渲染蓝光', stripCursor === 1, String(stripCursor))

  await keyPress(cdp, 'ArrowDown', 'ArrowDown', 40)
  const c2 = await ev(cdp, '__lrc.wordCursor()')
  const s2 = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BI.c 末字向下 → 换到下一行且游标清空（下一行无字级）',
    c2 === null && s2.activeLineId === l1,
    JSON.stringify({ c2, active: s2.activeLineId }),
  )

  await keyPress(cdp, 'ArrowUp', 'ArrowUp', 38)
  const c3 = await ev(cdp, '__lrc.wordCursor()')
  const s3 = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BI.c 向上跨行 → 落到上一行末字',
    c3 !== null && c3.lineId === l0 && c3.wordIndex === 1 && s3.activeLineId === l0,
    JSON.stringify({ c3, active: s3.activeLineId }),
  )

  await keyPress(cdp, 'ArrowUp', 'ArrowUp', 38)
  const c4 = await ev(cdp, '__lrc.wordCursor()')
  assert(
    checks,
    'BI.c 继续向上 → 本行首字',
    c4 !== null && c4.lineId === l0 && c4.wordIndex === 0,
    JSON.stringify(c4),
  )

  await keyPress(cdp, 'ArrowUp', 'ArrowUp', 38)
  const c5 = await ev(cdp, '__lrc.wordCursor()')
  assert(
    checks,
    'BI.c 首行首字向上 → 原地不动',
    c5 !== null && c5.lineId === l0 && c5.wordIndex === 0,
    JSON.stringify(c5),
  )

  // ---------- BI.d：放大态点字卡设游标；缩小态同一游标仍生效 ----------
  // 视口要完整含住两字（13000 / 14000），否则第二个字卡被裁到轨道外、点不中
  await setView(cdp, 12800, 2600)
  const chip = await ev(cdp, `__lrc.chipRect(${J(l0)}, 1)`)
  assert(checks, 'BI.d 放大态命中第二个字卡', chip !== null, JSON.stringify(chip))
  if (chip !== null) {
    const cx = Math.round(chip.x)
    const cy = Math.round(chip.y)
    await mouse(cdp, 'mousePressed', cx, cy, { buttons: 1 })
    await sleep(15)
    await mouse(cdp, 'mouseReleased', cx, cy, { buttons: 0 })
    await sleep(40)
  }
  const c6 = await ev(cdp, '__lrc.wordCursor()')
  const chipCursor = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l0)});return b?b.querySelectorAll('[data-word-chip][data-word-cursor]').length:-1})()`,
  )
  assert(
    checks,
    'BI.d 点击字卡 → 游标落在该字且字卡蓝光',
    c6 !== null && c6.lineId === l0 && c6.wordIndex === 1 && chipCursor === 1,
    JSON.stringify({ c6, chipCursor }),
  )

  await setView(cdp, 0, 60000)
  const stripSmall = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l0)});return b?b.querySelectorAll('[data-word-strip][data-word-cursor]').length:-1})()`,
  )
  assert(checks, 'BI.d 缩小态同一游标仍高亮对应字', stripSmall === 1, String(stripSmall))

  await keyPress(cdp, 'ArrowUp', 'ArrowUp', 38)
  const c7 = await ev(cdp, '__lrc.wordCursor()')
  assert(
    checks,
    'BI.d 缩小态上下键仍按字跳',
    c7 !== null && c7.lineId === l0 && c7.wordIndex === 0,
    JSON.stringify(c7),
  )

  await ev(cdp, '__lrc.store.getState().setPlayhead(15000)')
  await keyPress(cdp, 'Space', ' ', 32)
  const wordsSmall = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const lastSmall = await ev(cdp, '__lrc.last()')
  assert(
    checks,
    'BI.d 缩小态空格按游标写字',
    wordsSmall !== null && wordsSmall[0] === 15000 && lastSmall !== null && lastSmall.kind === 'word-timestamp',
    JSON.stringify({ wordsSmall, kind: lastSmall && lastSmall.kind }),
  )

  // ---------- BI.e：未切分行走行级，切分行走字级 ----------
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l1)})`)
  await ev(cdp, '__lrc.store.getState().setWordCursor(null)')
  await ev(cdp, '__lrc.store.getState().setPlayhead(17000)')
  await keyPress(cdp, 'Space', ' ', 32)
  const timesE = await ev(cdp, `__lrc.times(${J(l1)})`)
  const lastE = await ev(cdp, '__lrc.last()')
  assert(
    checks,
    'BI.e 未切分行 → 行级打轴',
    lastE !== null && lastE.kind === 'manual-timestamp' && timesE.length === 1 && timesE[0] === 17000,
    JSON.stringify({ kind: lastE && lastE.kind, timesE }),
  )

  await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
  await ev(cdp, '__lrc.store.getState().setWordCursor(null)')
  await ev(cdp, '__lrc.store.getState().setPlayhead(15500)')
  await keyPress(cdp, 'Space', ' ', 32)
  const wordsE = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const lastE2 = await ev(cdp, '__lrc.last()')
  assert(
    checks,
    'BI.e 切分行 → 字级打轴',
    lastE2 !== null && lastE2.kind === 'word-timestamp' && wordsE[0] === 15500,
    JSON.stringify({ kind: lastE2 && lastE2.kind, wordsE }),
  )

  // ---------- BI.f：歌词列表点行 → 字级游标落到该行首字 / 无字级行清空游标 ----------
  // 强制桌面视口：窄屏布局下歌词列表面板被收起，行本身不可见
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  await sleep(200)
  const visibleIds = await ev(cdp, '__lrc.visibleIds()')
  /** 读某一可见行文本热区的中心点（行根无 data 属性，只能按可见行下标定位）。 */
  const rowPoint = async (lineId) => {
    const index = visibleIds.indexOf(lineId)
    return ev(
      cdp,
      `(function(){
        var heads = [].slice.call(document.querySelectorAll('h2'));
        var head = null;
        for (var i = 0; i < heads.length; i++) {
          if ((heads[i].textContent || '').trim() === '歌词块') { head = heads[i]; break; }
        }
        if (head === null) return null;
        var panel = head.closest('header').parentElement;
        var rows = [].slice.call(panel.querySelectorAll('li [role="button"]'));
        var el = rows[${index}];
        if (el === undefined) return null;
        var r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()`,
    )
  }
  const clickRow = async (lineId) => {
    const point = await rowPoint(lineId)
    if (point === null) return null
    await mouse(cdp, 'mousePressed', point.x, point.y, { buttons: 1 })
    await sleep(15)
    await mouse(cdp, 'mouseReleased', point.x, point.y, { buttons: 0 })
    await sleep(80)
    return point
  }

  // l0 有字级时间戳：点行后游标落到首字
  const pointF0 = await clickRow(l0)
  const cursorF0 = await ev(cdp, '__lrc.wordCursor()')
  assert(
    checks,
    'BI.f 点有字级行 → 游标落到该行首字',
    pointF0 !== null && cursorF0 !== null && cursorF0.lineId === l0 && cursorF0.wordIndex === 0,
    JSON.stringify({ pointF0, cursorF0 }),
  )

  // l1 无字级时间戳：点行后游标清空，不留上一行的幽灵字游标
  const pointF1 = await clickRow(l1)
  const cursorF1 = await ev(cdp, '__lrc.wordCursor()')
  assert(
    checks,
    'BI.f 点无字级行 → 字级游标清空',
    pointF1 !== null && cursorF1 === null,
    JSON.stringify({ pointF1, cursorF1 }),
  )
}

/**
 * BJ：时间三位毫秒 + 缩小态字卡条横向滚动容器。
 *
 * 覆盖：行级卡片标签 `mm:ss.mmm`、操作日志描述三位毫秒（全局收敛）、
 * 放大态 chip `ss.mmm`、缩小态字卡条溢出后 `scrollWidth > clientWidth`（可滚动但不显滚动条）。
 */
async function testBJ(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids

  // ---------- BJ.a：缩小态行级时间标签三位毫秒 ----------
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().stampLine(${J(l0)}, 12120)`)
  await setView(cdp, 0, 20000)
  const lineText = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l0)});return b?b.textContent:''})()`,
  )
  assert(checks, 'BJ.a 行级时间标签三位毫秒', /00:12\.120/.test(lineText), JSON.stringify(lineText))

  // ---------- BJ.a2：全局收敛 —— 操作日志描述同样三位毫秒 ----------
  // 刻度尺是 canvas 绘制，文本不进 DOM，无法直接断言；改断言"同一 formatTimecode
  // 调用族"的日志描述，证明 formatTimecode 本体已全局三位（而非仅块标签走特例）。
  const lastDesc = await ev(
    cdp,
    `(function(){var e=__lrc.last();return e&&e.description?e.description:''})()`,
  )
  assert(checks, 'BJ.a2 日志描述三位毫秒', /00:12\.120/.test(lastDesc), JSON.stringify(lastDesc))

  // ---------- BJ.b：放大态 chip 时间三位毫秒 ----------
  await ev(cdp, `__lrc.store.getState().stampWordAt(${J(l0)}, 0, 12008)`)
  await setView(cdp, 11500, 2600)
  const chipText = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l0)});var c=b?b.querySelector('[data-word-chip]'):null;return c?c.textContent:''})()`,
  )
  assert(checks, 'BJ.b 放大态 chip 时间三位毫秒', /^12\.008/.test(chipText), JSON.stringify(chipText))

  // ---------- BJ.c：缩小态字卡条溢出 → 可横向滚动 ----------
  const segCount = await ev(
    cdp,
    `(function(){
       var st=__lrc.store.getState();
       var line=st.document.lines.filter(function(l){return l.id===${J(l1)}})[0];
       if(!line) return -1;
       var t=line.text, segs=[], times=[];
       for(var i=0;i<t.length;i++){segs.push({start:i,end:i+1,text:t.charAt(i)});times.push(20000+i*100);}
       var r=st.commitWordSegments(${J(l1)}, segs, {times: times});
       return r.ok ? segs.length : -1;
     })()`,
  )
  await setView(cdp, 16500, 20000)
  const strip = await ev(
    cdp,
    `(function(){
       var b=__lrc.block(${J(l1)});
       var s=b?b.querySelector('[data-word-strip-scroll]'):null;
       return s?{sw:s.scrollWidth,cw:s.clientWidth,n:s.querySelectorAll('[data-word-strip]').length}:null;
     })()`,
  )
  assert(checks, 'BJ.c 切分成功', segCount > 0, JSON.stringify(segCount))
  assert(
    checks,
    'BJ.c 缩小态字卡条内容溢出且可滚动',
    strip !== null && strip.n === segCount && strip.sw > strip.cw,
    JSON.stringify(strip),
  )
}

/**
 * BK：点行落游标 + 左右键字级微调 + 字卡条死区跟随滚动。
 *
 * 覆盖：缩小态点行体 → 游标落首字（蓝光在字卡条内）、整行拖动不清游标、
 * 有游标时左右键只微调该字（±10ms）且行级不变、超长字卡条按死区跟随滚动。
 */
async function testBK(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids

  // 行体命中点：块上半部（避开底部字卡条，确保不落在 chip 上）
  const bodyPoint = async (id) => {
    const r = await ev(cdp, `__lrc.rect(${J(id)})`)
    const x = Math.round(r.left + r.width / 2)
    const y = Math.round(r.top + Math.max(6, r.height * 0.28))
    const hit = await ev(cdp, `__lrc.elementAt(${x}, ${y})`)
    if (hit !== id) throw new Error('BK body point miss: ' + hit)
    return { x, y }
  }

  // ---------- BK.a：缩小态点行体 → 游标落首字 + 蓝光在字卡条内 ----------
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().stampLine(${J(l0)}, 12000)`)
  await ev(cdp, `__lrc.store.getState().stampWordAt(${J(l0)}, 0, 12000)`)
  await ev(cdp, `__lrc.store.getState().stampWordAt(${J(l0)}, 1, 13000)`)
  await ev(cdp, '__lrc.store.getState().setWordCursor(null)')
  await setView(cdp, 11000, 24000)
  const pointA = await bodyPoint(l0)
  await mouse(cdp, 'mousePressed', pointA.x, pointA.y)
  await sleep(20)
  await mouse(cdp, 'mouseReleased', pointA.x, pointA.y)
  await sleep(100)
  const cursorA = await ev(cdp, '__lrc.store.getState().wordCursor')
  const litA = await ev(
    cdp,
    `(function(){
       var b=__lrc.block(${J(l0)});
       var s=b?b.querySelector('[data-word-strip-scroll]'):null;
       return s?s.querySelectorAll('[data-word-strip][data-word-cursor]').length:0;
     })()`,
  )
  assert(
    checks,
    'BK.a 点缩小态行体 → 游标落首字',
    cursorA !== null && cursorA.lineId === l0 && cursorA.wordIndex === 0,
    JSON.stringify(cursorA),
  )
  assert(checks, 'BK.a 蓝光渲染在字卡条内', litA === 1, JSON.stringify(litA))

  // ---------- BK.b：整行拖动不清空 / 不篡改游标 ----------
  const timesBefore = await ev(cdp, `__lrc.times(${J(l0)})`)
  const pointB = await bodyPoint(l0)
  await mouse(cdp, 'mousePressed', pointB.x, pointB.y)
  await sleep(20)
  await mouse(cdp, 'mouseMoved', pointB.x + 20, pointB.y)
  await sleep(20)
  await mouse(cdp, 'mouseMoved', pointB.x + 90, pointB.y)
  await sleep(20)
  await mouse(cdp, 'mouseReleased', pointB.x + 90, pointB.y)
  await sleep(140)
  const cursorB = await ev(cdp, '__lrc.store.getState().wordCursor')
  const timesAfter = await ev(cdp, `__lrc.times(${J(l0)})`)
  assert(
    checks,
    'BK.b 整行拖动后游标仍为首字',
    cursorB !== null && cursorB.lineId === l0 && cursorB.wordIndex === 0,
    JSON.stringify(cursorB),
  )
  assert(
    checks,
    'BK.b 拖动确实移动了行（游标未被拖动分支改写）',
    Array.isArray(timesAfter) && timesAfter[0] !== timesBefore[0],
    JSON.stringify({ timesBefore, timesAfter }),
  )

  // ---------- BK.c：有游标时左右键只微调该字 ----------
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().stampLine(${J(l0)}, 12000)`)
  await ev(cdp, `__lrc.store.getState().stampWordAt(${J(l0)}, 0, 12000)`)
  await ev(cdp, `__lrc.store.getState().stampWordAt(${J(l0)}, 1, 13000)`)
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l0)}, 1)`)
  await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
  await sleep(60)
  const wordsRight = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const timesRight = await ev(cdp, `__lrc.times(${J(l0)})`)
  await keyPress(cdp, 'ArrowLeft', 'ArrowLeft', 37)
  await sleep(60)
  const wordsLeft = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  assert(
    checks,
    'BK.c 右移只微调字级 +10ms',
    wordsRight[0] === 12000 && wordsRight[1] === 13010,
    JSON.stringify(wordsRight),
  )
  assert(
    checks,
    'BK.c 左移把字级调回 13000',
    wordsLeft[1] === 13000,
    JSON.stringify(wordsLeft),
  )
  assert(checks, 'BK.c 行级时间不变', timesRight[0] === 12000, JSON.stringify(timesRight))

  // ---------- BK.d：字卡条死区跟随滚动 ----------
  const segCount = await ev(
    cdp,
    `(function(){
       var st=__lrc.store.getState();
       var line=st.document.lines.filter(function(l){return l.id===${J(l1)}})[0];
       if(!line) return -1;
       var t=line.text, segs=[], times=[];
       for(var i=0;i<t.length;i++){segs.push({start:i,end:i+1,text:t.charAt(i)});times.push(20000+i*100);}
       var r=st.commitWordSegments(${J(l1)}, segs, {times: times});
       return r.ok ? segs.length : -1;
     })()`,
  )
  await setView(cdp, 16500, 20000)
  const readScroll = () =>
    ev(
      cdp,
      `(function(){
         var b=__lrc.block(${J(l1)});
         var s=b?b.querySelector('[data-word-strip-scroll]'):null;
         return s?s.scrollLeft:null;
       })()`,
    )
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l1)}, 0)`)
  await sleep(450)
  const scrollStart = await readScroll()
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l1)}, ${segCount - 1})`)
  await sleep(700)
  const scrollEnd = await readScroll()
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l1)}, 0)`)
  await sleep(700)
  const scrollBack = await readScroll()
  assert(checks, 'BK.d 切分成功（超长字卡条）', segCount > 0, JSON.stringify(segCount))
  assert(
    checks,
    'BK.d 游标到末尾 → 字卡条向右滚动',
    typeof scrollEnd === 'number' && scrollEnd > 0,
    JSON.stringify({ scrollStart, scrollEnd }),
  )
  assert(
    checks,
    'BK.d 游标回开头 → 字卡条回滚到 0',
    typeof scrollBack === 'number' && scrollBack < 5,
    JSON.stringify({ scrollBack }),
  )
}

/**
 * BL：行首拖动接吸附——吸附候选含「本行字级时间」。
 *
 * 覆盖：拖行首靠近本行首字（12008）时被吸附并显示辅助线；松手后行首与首字重合，
 * 且推土机判定 `字级 < 行首` 为 false，字级原样保留、delta 只有行首一项；
 * 对照：关吸附后越过首字，首字被推平到新行首。
 */
async function testBL(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const id = ids[0]
  // 放大态才有 word 卡片与行首热区（同 BE）
  await ev(cdp, '__lrc.setView(11500, 2200)')
  await sleep(180)
  const view = await ev(cdp, '__lrc.viewInfo()')
  const ppms = view.pixelsPerMs
  assert(checks, 'BL.setup 放大态 ppms ≥ 0.3', ppms >= 0.3, `ppms=${ppms}`)

  // 只留「本行字级」一类候选：关播放头 / 其他行 / 网格
  await ev(
    cdp,
    '__lrc.updateSettings({ snapEnabled: true, snapToPlayhead: false, snapToLineTimes: false, snapToGrid: false })',
  )
  // 固定基线：行首 12120、首字 12008（在行首左侧 112ms）、次字 13343
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(id)})`)
  await ev(cdp, `__lrc.store.getState().stampLine(${J(id)}, 12120)`)
  await ev(cdp, `__lrc.store.getState().stampWordAt(${J(id)}, 0, 12008)`)
  await ev(cdp, `__lrc.store.getState().stampWordAt(${J(id)}, 1, 13343)`)
  await sleep(120)

  const timesBefore = await ev(cdp, `__lrc.times(${J(id)})`)
  const wordsBefore = await ev(cdp, `__lrc.wordTimes(${J(id)})`)
  const startMs = timesBefore.length === 1 ? timesBefore[0] : null
  const firstWordMs = Array.isArray(wordsBefore) ? wordsBefore[0] : null
  assert(
    checks,
    'BL.setup 基线：行首 12120 / 首字 12008',
    startMs === 12120 && firstWordMs === 12008 && wordsBefore[1] === 13343,
    J({ timesBefore, wordsBefore }),
  )

  // 落点：首字右侧 3px（裸落点距首字 3px，在 8px 吸附阈值内 → 应吸回首字）
  const dxToSnap = Math.round((firstWordMs - startMs) * ppms) + 3
  const rectBefore = await ev(cdp, `__lrc.rect(${J(id)})`)
  const logBefore = await ev(cdp, '__lrc.logLen()')
  let mid = null
  await dragBlockEdge(cdp, id, dxToSnap, async () => {
    mid = {
      guide: await ev(
        cdp,
        `(function(){var g=document.querySelector('[data-snap-guide]');return g?{display:g.style.display,ms:g.dataset.snapMs}:null})()`,
      ),
      rect: await ev(cdp, `__lrc.rect(${J(id)})`),
      logLen: await ev(cdp, '__lrc.logLen()'),
      times: await ev(cdp, `__lrc.times(${J(id)})`),
    }
  })

  const timesAfter = await ev(cdp, `__lrc.times(${J(id)})`)
  const wordsAfter = await ev(cdp, `__lrc.wordTimes(${J(id)})`)
  const logAfter = await ev(cdp, '__lrc.logLen()')
  const last = await ev(cdp, '__lrc.last()')

  // BL.a 拖动中：吸附到首字 + 几何按吸附后位移预览 + 零 store 写入
  assert(
    checks,
    'BL.a 拖动中辅助线吸附到本行首字',
    mid !== null && mid.guide !== null && mid.guide.display === 'block' &&
      Number(mid.guide.ms) === firstWordMs,
    J(mid && mid.guide),
  )
  assert(
    checks,
    'BL.a 拖动中块左缘按吸附后位移预览',
    mid !== null &&
      Math.abs(mid.rect.left - rectBefore.left - (firstWordMs - startMs) * ppms) <= 2,
    `Δleft=${mid ? (mid.rect.left - rectBefore.left).toFixed(1) : 'n/a'} 期望 ${((firstWordMs - startMs) * ppms).toFixed(1)}`,
  )
  assert(
    checks,
    'BL.a 拖动中零 store 写入',
    mid !== null && mid.logLen === logBefore && eq(mid.times, timesBefore),
    `logLen=${mid ? mid.logLen : 'n/a'}/${logBefore} times=${mid ? J(mid.times) : 'n/a'}`,
  )

  // BL.b 松手后：行首吸到首字，字级未被推平，delta 只有行首一项
  assert(
    checks,
    'BL.b 松手后行首吸到首字 12008',
    timesAfter.length === 1 && timesAfter[0] === firstWordMs,
    J(timesAfter),
  )
  assert(
    checks,
    'BL.b 首字时间未被推平（仍为 12008）',
    wordsAfter[0] === firstWordMs && wordsAfter[1] === wordsBefore[1],
    J(wordsAfter),
  )
  assert(checks, 'BL.b 日志恰好 +1', logAfter === logBefore + 1, `${logBefore} -> ${logAfter}`)
  assert(checks, 'BL.b kind=manual-timestamp', last.kind === 'manual-timestamp', last.kind)
  const values = last.delta !== undefined && last.delta.mode === 'absolute' ? last.delta.values : null
  assert(
    checks,
    'BL.b values 仅行首一项（字级未被推平）',
    values !== null && values.length === 1 &&
      values[0].lineId === id && values[0].wordIndex === null && values[0].timeMs === firstWordMs,
    J(values),
  )

  // BL.c 对照：关吸附后越过首字 → 推土机把首字推平到新行首
  await ev(cdp, '__lrc.updateSettings({ snapEnabled: false })')
  const start2 = timesAfter[0]
  const dx2 = Math.max(1, Math.round(15 * ppms))
  let mid2 = null
  await dragBlockEdge(cdp, id, dx2, async () => {
    mid2 = await ev(
      cdp,
      `(function(){var g=document.querySelector('[data-snap-guide]');return g?{display:g.style.display,ms:g.dataset.snapMs}:null})()`,
    )
  })
  const times2 = await ev(cdp, `__lrc.times(${J(id)})`)
  const words2 = await ev(cdp, `__lrc.wordTimes(${J(id)})`)
  const last2 = await ev(cdp, '__lrc.last()')
  const expected2 = start2 + Math.round(dx2 / ppms)
  assert(
    checks,
    'BL.c 关吸附后辅助线不再吸首字',
    mid2 !== null && mid2.display === 'block' && Number(mid2.ms) !== firstWordMs,
    J(mid2),
  )
  assert(
    checks,
    'BL.c 关吸附越过首字：行首 = 起点 + 位移',
    times2.length === 1 && times2[0] === expected2,
    `${J(times2)} 期望 ${expected2}`,
  )
  assert(
    checks,
    'BL.c 关吸附越过首字：首字被推平到新行首',
    words2[0] === expected2 && words2[1] === wordsBefore[1],
    `${J(words2)} 期望 ${expected2}`,
  )
  const values2 = last2.delta !== undefined && last2.delta.mode === 'absolute' ? last2.delta.values : null
  assert(
    checks,
    'BL.c values = 行首 + 被推平首字',
    values2 !== null && values2.length === 2 &&
      values2[0].lineId === id && values2[0].wordIndex === null && values2[0].timeMs === expected2 &&
      values2[1].lineId === id && values2[1].wordIndex === 0 && values2[1].timeMs === expected2,
    J(values2),
  )

  // 组尾恢复默认设置
  await ev(
    cdp,
    '__lrc.updateSettings({ snapEnabled: true, snapToPlayhead: true, snapToLineTimes: true, snapToGrid: false })',
  )
}

/**
 * BM：Word 导入接线冒烟。
 *
 * 只断 UI 层契约：真实点击「导入」菜单项后，`pickFile` 挂到 body 上的隐藏
 * `<input type="file">` 的 `accept` 必须含 `.docx`。真的上传 `.docx` 需要
 * 手搓 zip fixture，成本高且解析细节（表格 / 文本框）靠人工目测，故不做。
 */
async function testBM(cdp, checks) {
  const opened = await ev(
    cdp,
    `(function(){var b=document.querySelector('[data-topbar-import]');if(b===null)return false;b.click();return true})()`,
  )
  await sleep(60)
  const clicked = await ev(
    cdp,
    `(function(){var b=document.querySelector('[data-import-text]');if(b===null)return false;b.click();return true})()`,
  )
  await sleep(80)

  const accept = await ev(
    cdp,
    `(function(){var list=document.querySelectorAll('input[type=file]');var el=list[list.length-1];return el?el.accept:null})()`,
  )
  assert(checks, 'BM.a 菜单项可点击并触发文件选择', opened === true && clicked === true, J({ opened, clicked }))
  assert(
    checks,
    'BM.b accept 含 .docx / .lrc / .txt',
    typeof accept === 'string' &&
      accept.indexOf('.docx') >= 0 &&
      accept.indexOf('.lrc') >= 0 &&
      accept.indexOf('.txt') >= 0,
    J(accept),
  )

  // 清理：移除本次点击创建的隐藏 input（其 pickFile 仍在等待 change 事件，页面重载即弃）
  await ev(
    cdp,
    `(function(){var list=document.querySelectorAll('input[type=file]');if(list.length){list[list.length-1].remove()}return list.length})()`,
  )
}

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
async function testBN(cdp, checks) {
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
      'BN.k 窄屏渲染底部工具栏且两个按钮可见',
      narrowToolbar.visible === true && narrowToolbar.buttons === 2,
      J(narrowToolbar),
    )
    // 根节点 p-1（4px）把底栏从视口底缘托起，故留 5px 容差
    assert(
      checks,
      'BN.m 底部工具栏贴近视口底缘（含根节点 4px 留白）',
      narrowToolbar.bottom !== null && Math.abs(narrowToolbar.innerHeight - narrowToolbar.bottom) <= 5,
      J(narrowToolbar),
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
    const opSheet = await ev(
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
      'BN.o 点「操作」打开操作面板（面板出现、无遮罩）',
      actionFeedback.clicked.clicked === true &&
        opSheet.panel === true &&
        opSheet.backdrop === false &&
        opSheet.opPanel === true,
      J({ clicked: actionFeedback.clicked, opSheet }),
    )
    // 关掉抽屉，避免面板干扰后续断言
    await dragSheetDown(cdp, 500)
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

// BO. 日志头部：全选 / 计数 / 撤销 + Ctrl+Z 接线（2d-1b）
async function testBO(cdp, checks) {
  // 造两条可撤销记录（remove-line）作为被测目标；appendBlankLine 本身不写日志
  const ids = await ev(
    cdp,
    `(function(){
      var s = __lrc.store.getState();
      var a = s.appendBlankLine('BO-A');
      s = __lrc.store.getState();
      var b = s.appendBlankLine('BO-B');
      s = __lrc.store.getState();
      s.removeLine(a);
      __lrc.store.getState().removeLine(b);
      return { logLen: __lrc.logLen() };
    })()`,
  )
  await sleep(150)

  // 桌面 1280 默认展开日志面板；只有未展开时才点入口，避免把已开的面板点成收起
  const ensureLogHeader = async () => {
    const has = await ev(cdp, `document.querySelector('[data-log-header]') !== null`)
    if (has) return
    await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[title="工作日志"]');
        if (btn !== null) btn.click();
        return btn !== null;
      })()`,
    )
    await sleep(200)
  }
  await ensureLogHeader()

  const header = await ev(
    cdp,
    `(function(){
      var h = document.querySelector('[data-log-header]');
      return {
        exists: h !== null,
        hasSelectAll: !!(h && h.querySelector('[data-select-all]')),
        hasUndoLast: !!(h && h.querySelector('[data-undo-last]'))
      };
    })()`,
  )
  assert(
    checks,
    'BO.a 日志头部存在且含全选框',
    header.exists === true && header.hasSelectAll === true,
    J({ header, setup: ids }),
  )

  // 点全选 → 计数 = 列表里带 checkbox 的行数（细行没有勾选框，自然不计入）
  const selectAllOnce = async () =>
    ev(
      cdp,
      `(function(){
        var h = document.querySelector('[data-log-header]');
        var cb = h ? h.querySelector('[data-select-all]') : null;
        if (cb !== null) cb.click();
        var rows = document.querySelectorAll('li[data-entry-id] input[type="checkbox"]');
        var count = h ? h.querySelector('[data-selection-count]') : null;
        return {
          rows: rows.length,
          n: count ? Number((count.textContent || '').replace(/[^0-9]/g, '')) : null,
          hasUndoSelected: !!(h && h.querySelector('[data-undo-selected]')),
          hasUndoLast: !!(h && h.querySelector('[data-undo-last]'))
        };
      })()`,
    )
  const all1 = await selectAllOnce()
  await sleep(80)
  assert(
    checks,
    'BO.b 全选后计数等于带 checkbox 的行数且「撤销所选」可用',
    all1.rows > 0 && all1.n === all1.rows && all1.hasUndoSelected === true,
    J(all1),
  )

  const all2 = await selectAllOnce()
  await sleep(80)
  assert(
    checks,
    'BO.c 再点全选取消：计数消失、「撤销」回归',
    all2.n === null && all2.hasUndoLast === true,
    J(all2),
  )

  const one = await ev(
    cdp,
    `(function(){
      var row = document.querySelector('li[data-entry-id] input[type="checkbox"]');
      if (row !== null) row.click();
      var sel = document.querySelector('[data-select-all]');
      var h = document.querySelector('[data-log-header]');
      return {
        rows: document.querySelectorAll('li[data-entry-id] input[type="checkbox"]').length,
        aria: sel ? sel.getAttribute('aria-checked') : null,
        hasCount: !!(h && h.querySelector('[data-selection-count]'))
      };
    })()`,
  )
  await sleep(80)
  assert(
    checks,
    'BO.d 只勾一行 → 全选框呈半选（aria-checked=mixed）',
    one.rows >= 2 && one.aria === 'mixed' && one.hasCount === true,
    J(one),
  )

  // 焦点留在全选框上派发 Ctrl+Z：checkbox 豁免生效，日志最后一条被撤销
  const beforeUndo = await ev(cdp, `__lrc.logLen()`)
  await ev(
    cdp,
    `(function(){
      var h = document.querySelector('[data-log-header]');
      var cb = h ? h.querySelector('[data-select-all]') : null;
      if (cb === null) return false;
      cb.focus();
      cb.click();
      return document.activeElement === cb;
    })()`,
  )
  await sleep(60)
  await keyPress(cdp, 'KeyZ', 'z', 90, 2)
  await sleep(150)
  const afterKeyUndo = await ev(
    cdp,
    `(function(){
      var es = __lrc.state().log.entries;
      var last = es.length ? es[es.length - 1] : null;
      return {
        len: es.length,
        status: last ? last.status : null,
        activeTag: document.activeElement ? document.activeElement.tagName : 'none'
      };
    })()`,
  )
  assert(
    checks,
    'BO.e 焦点在全选框上时 Ctrl+Z 撤销最后一条',
    afterKeyUndo.len === beforeUndo && afterKeyUndo.status === 'undone',
    J({ beforeUndo, afterKeyUndo }),
  )

  // 焦点在行编辑文本框内：Ctrl+Z 不碰日志（原生撤销保留）
  const beforeTyping = await ev(
    cdp,
    `(function(){ var es = __lrc.state().log.entries; var last = es.length ? es[es.length - 1] : null;
      return { len: es.length, status: last ? last.status : null }; })()`,
  )
  await openLineSheet(cdp, 0)
  const focused = await ev(
    cdp,
    `(function(){
      var el = document.querySelector('[data-primary-text]');
      if (el === null) return { focused: false, tag: 'none' };
      el.focus();
      return { focused: document.activeElement === el, tag: document.activeElement ? document.activeElement.tagName : 'none' };
    })()`,
  )
  await keyPress(cdp, 'KeyZ', 'z', 90, 2)
  await sleep(120)
  const afterTyping = await ev(
    cdp,
    `(function(){ var es = __lrc.state().log.entries; var last = es.length ? es[es.length - 1] : null;
      return { len: es.length, status: last ? last.status : null }; })()`,
  )
  assert(
    checks,
    'BO.f 行编辑输入框内 Ctrl+Z 不改日志（原生撤销保留）',
    focused.focused === true &&
      afterTyping.len === beforeTyping.len &&
      afterTyping.status === beforeTyping.status,
    J({ focused, beforeTyping, afterTyping }),
  )
  await ev(cdp, '__lrc.closeDialog()')
  await sleep(120)

  // 清空所有可撤销目标（演示文档自带若干日志，需全部撤销）→ 点「撤销」应给出 toast
  await ev(
    cdp,
    `(function(){
      var n = 0;
      while (n < 200) {
        var s = __lrc.store.getState();
        if (!s.undoLastAction()) break;
        n++;
      }
      return n;
    })()`,
  )
  await sleep(100)
  const noTarget = await ev(
    cdp,
    `(function(){
      var h = document.querySelector('[data-log-header]');
      var btn = h ? h.querySelector('[data-undo-last]') : null;
      if (btn === null) return { clicked: false, text: null };
      btn.click();
      return { clicked: true, text: null };
    })()`,
  )
  await sleep(150)
  const noTargetToast = await ev(
    cdp,
    `(function(){ var el = document.querySelector('[role="status"]');
      return { text: el ? (el.textContent || '').trim() : null }; })()`,
  )
  assert(
    checks,
    'BO.g 无可撤销目标时点「撤销」弹出提示',
    noTarget.clicked === true &&
      noTargetToast.text !== null &&
      noTargetToast.text.indexOf('没有可撤销的记录') >= 0,
    J({ noTarget, noTargetToast }),
  )

  // 勾选一条（已撤销记录）后点「撤销所选」→ 计数消失、「撤销」回归
  // 筛选已折叠进弹层：先打开弹层把已撤销记录切到「正常」显示（细行没有勾选框），
  // 再点遮罩关闭，避免遮罩挡住列表的勾选操作。
  await ev(
    cdp,
    `(function(){
      var btn = document.querySelector('[data-log-filter-toggle]');
      if (btn !== null) btn.click();
      return btn !== null;
    })()`,
  )
  await sleep(150)
  await ev(
    cdp,
    `(function(){
      var btn = document.querySelector('[data-filter-archived="normal"]');
      if (btn !== null) btn.click();
      return btn !== null;
    })()`,
  )
  await sleep(150)
  await ev(
    cdp,
    `(function(){
      var mask = document.querySelector('[aria-label="关闭筛选"]');
      if (mask !== null) mask.click();
      return mask !== null;
    })()`,
  )
  await sleep(150)
  const undoSelected = await ev(
    cdp,
    `(function(){
      var row = document.querySelector('li[data-entry-id] input[type="checkbox"]');
      if (row !== null) row.click();
      var h = document.querySelector('[data-log-header]');
      var undoBtn = h ? h.querySelector('[data-undo-selected]') : null;
      if (undoBtn !== null) undoBtn.click();
      return {
        rows: document.querySelectorAll('li[data-entry-id] input[type="checkbox"]').length,
        clicked: undoBtn !== null
      };
    })()`,
  )
  await sleep(150)
  const afterUndoSelected = await ev(
    cdp,
    `(function(){
      var h = document.querySelector('[data-log-header]');
      return {
        hasCount: !!(h && h.querySelector('[data-selection-count]')),
        hasUndoLast: !!(h && h.querySelector('[data-undo-last]'))
      };
    })()`,
  )
  assert(
    checks,
    'BO.h 勾选后点「撤销所选」：计数消失、「撤销」回归',
    undoSelected.clicked === true && undoSelected.rows > 0 &&
      afterUndoSelected.hasCount === false && afterUndoSelected.hasUndoLast === true,
    J({ undoSelected, afterUndoSelected }),
  )
}

// BP. 日志筛选折叠弹层 + 顶栏冗余入口清理（2d-1c）
async function testBP(cdp, checks) {
  // 桌面 1280 默认展开日志面板；只有未展开时才点入口，避免把已开的面板点成收起
  const ensureLogHeader = async () => {
    const has = await ev(cdp, `document.querySelector('[data-log-header]') !== null`)
    if (has) return
    await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[title="工作日志"]');
        if (btn !== null) btn.click();
        return btn !== null;
      })()`,
    )
    await sleep(200)
  }
  const readFilterState = async () =>
    ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-log-filter-toggle]');
        return {
          dot: !!document.querySelector('[data-filter-dot]'),
          accent: btn !== null && (btn.className || '').indexOf('text-accent') >= 0
        };
      })()`,
    )
  const openPopover = async () => {
    await ev(
      cdp,
      `(function(){
        var btn = document.querySelector('[data-log-filter-toggle]');
        if (btn !== null) btn.click();
        return btn !== null;
      })()`,
    )
    await sleep(150)
  }
  const closePopover = async () => {
    await ev(
      cdp,
      `(function(){
        var mask = document.querySelector('[aria-label="关闭筛选"]');
        if (mask !== null) mask.click();
        return mask !== null;
      })()`,
    )
    await sleep(150)
  }
  const clickLogTab = async (label) => {
    const result = await ev(
      cdp,
      `(function(){
        var h = document.querySelector('[data-log-header]');
        var root = h ? h.parentElement : null;
        var nav = root ? root.querySelector('nav') : null;
        var bs = nav ? nav.querySelectorAll('button') : [];
        for (var i = 0; i < bs.length; i++) {
          if ((bs[i].textContent || '').trim() === ${JSON.stringify(label)}) { bs[i].click(); return { clicked: true }; }
        }
        return { clicked: false, count: bs.length };
      })()`,
    )
    await sleep(150)
    return result
  }

  await ensureLogHeader()

  // BP.a 顶栏两个冗余入口已删除，右侧容器只保留三个纯图标
  const topbar = await ev(
    cdp,
    `(function(){
      var right = document.querySelector('header [data-topbar-right]');
      var nodes = document.querySelectorAll('header button, header label, header span');
      var texts = [];
      for (var i = 0; i < nodes.length; i++) texts.push((nodes[i].textContent || '').trim());
      return {
        rightExists: right !== null,
        rightIcons: right === null ? -1 :
          right.querySelectorAll('[data-topbar-import], [data-topbar-export], [data-topbar-settings]').length,
        hasGradeLabel: texts.indexOf('分级回退') >= 0,
        hasUndoKind: texts.indexOf('撤销该类型全部记录') >= 0,
        hasSelect: document.querySelector('header select') !== null
      };
    })()`,
  )
  assert(
    checks,
    'BP.a 顶栏「分级回退 / 撤销该类型全部记录」已移除且右侧只剩三个图标',
    topbar.rightExists === true &&
      topbar.rightIcons === 3 &&
      topbar.hasGradeLabel === false &&
      topbar.hasUndoKind === false &&
      topbar.hasSelect === false,
    J(topbar),
  )

  // BP.b 默认不渲染弹层，旧的平铺 chip 不在 DOM
  const closed = await ev(
    cdp,
    `(function(){
      var btns = document.querySelectorAll('button');
      var flatStatus = false;
      for (var i = 0; i < btns.length; i++) {
        if ((btns[i].textContent || '').trim() === '只看生效') { flatStatus = true; break; }
      }
      return {
        toggle: document.querySelector('[data-log-filter-toggle]') !== null,
        popover: document.querySelector('[data-log-filter-popover]') !== null,
        flatStatus: flatStatus
      };
    })()`,
  )
  assert(
    checks,
    'BP.b 默认不渲染筛选弹层，三组平铺 chip 已消失',
    closed.toggle === true && closed.popover === false && closed.flatStatus === false,
    J(closed),
  )

  // BP.c 「总」页签打开弹层 → 状态 / 已撤销 / 类型三段齐全
  await openPopover()
  const opened = await ev(
    cdp,
    `(function(){
      var p = document.querySelector('[data-log-filter-popover]');
      return {
        popover: p !== null,
        status: !!(p && p.querySelector('[data-filter-section="status"]')),
        archived: !!(p && p.querySelector('[data-filter-section="archived"]')),
        kind: !!(p && p.querySelector('[data-filter-section="kind"]'))
      };
    })()`,
  )
  assert(
    checks,
    'BP.c 「总」页签弹层含状态 / 已撤销 / 类型三段',
    opened.popover === true && opened.status === true && opened.archived === true && opened.kind === true,
    J(opened),
  )

  // BP.d 选「只看已撤销」→ 按钮 accent + 圆点
  await ev(
    cdp,
    `(function(){
      var btn = document.querySelector('[data-filter-status="undone"]');
      if (btn !== null) btn.click();
      return btn !== null;
    })()`,
  )
  await sleep(150)
  await closePopover()
  const dotted = await readFilterState()
  assert(
    checks,
    'BP.d 非默认筛选时按钮变 accent 并显示圆点',
    dotted.dot === true && dotted.accent === true,
    J(dotted),
  )
  // 恢复默认筛选（全部）
  await openPopover()
  await ev(
    cdp,
    `(function(){
      var btn = document.querySelector('[data-filter-status="all"]');
      if (btn !== null) btn.click();
      return btn !== null;
    })()`,
  )
  await sleep(150)
  await closePopover()

  // BP.e 切到「修改」页签再开弹层：不暴露状态 / 已撤销段，只留类型
  const switched = await clickLogTab('修改')
  await openPopover()
  const editsFilter = await ev(
    cdp,
    `(function(){
      var p = document.querySelector('[data-log-filter-popover]');
      return {
        popover: p !== null,
        statusChip: p ? p.querySelectorAll('[data-filter-status]').length : -1,
        statusSection: !!(p && p.querySelector('[data-filter-section="status"]')),
        archivedSection: !!(p && p.querySelector('[data-filter-section="archived"]')),
        kindSection: !!(p && p.querySelector('[data-filter-section="kind"]'))
      };
    })()`,
  )
  assert(
    checks,
    'BP.e 非「总」页签弹层只保留类型段',
    switched.clicked === true &&
      editsFilter.popover === true &&
      editsFilter.statusChip === 0 &&
      editsFilter.statusSection === false &&
      editsFilter.archivedSection === false &&
      editsFilter.kindSection === true,
    J({ switched, editsFilter }),
  )

  // BP.f 「修改」页签下仅类型筛选为非默认 → 圆点亮；恢复全部 → 圆点灭
  await ev(
    cdp,
    `(function(){
      var btn = document.querySelector('[data-filter-kind]');
      if (btn !== null) btn.click();
      return btn !== null;
    })()`,
  )
  await sleep(150)
  await closePopover()
  const kindDotted = await readFilterState()
  await openPopover()
  await ev(
    cdp,
    `(function(){
      var btn = document.querySelector('[data-filter-kind-all]');
      if (btn !== null) btn.click();
      return btn !== null;
    })()`,
  )
  await sleep(150)
  await closePopover()
  const kindCleared = await readFilterState()
  assert(
    checks,
    'BP.f 非「总」页签仅类型筛选时圆点亮，恢复全部后圆点灭',
    kindDotted.dot === true &&
      kindDotted.accent === true &&
      kindCleared.dot === false &&
      kindCleared.accent === false,
    J({ kindDotted, kindCleared }),
  )

  // 复位：回到「总」页签
  await clickLogTab('总')
}

/**
 * BQ：波形区音频空状态蒙版。
 *
 * 只断两件事：无音频时蒙版是唯一入口（且顶栏不再重复「未加载音频」文字）；
 * 走真实导入后蒙版必须消失。音频状态从顶栏收敛到波形区是本轮的产品决定。
 */
async function testBQ(cdp, checks) {
  const empty = await ev(
    cdp,
    `(function(){
      var mask = document.querySelector('[data-wave-empty]');
      var btn = mask === null ? null : mask.querySelector('[data-wave-import]');
      var header = document.querySelector('header');
      return {
        mask: mask !== null,
        btn: btn !== null,
        text: btn === null ? '' : (btn.textContent || '').trim(),
        headerText: header === null ? '' : (header.textContent || '')
      };
    })()`,
  )
  assert(
    checks,
    'BQ.a 无音频时波形区蒙版含「未加载音频 · 点击导入」，顶栏不再出现该文字',
    empty.mask === true &&
      empty.btn === true &&
      empty.text.indexOf('未加载音频') >= 0 &&
      empty.headerText.indexOf('未加载音频') < 0,
    J({ mask: empty.mask, btn: empty.btn, text: empty.text, headerText: empty.headerText }),
  )

  // BQ.b 走顶栏图标导入真实 WAV → 蒙版必须从 DOM 消失
  await setupAudio(cdp)
  const stillThere = await ev(cdp, `document.querySelector('[data-wave-empty]') !== null`)
  assert(checks, 'BQ.b 导入音频后波形区蒙版从 DOM 消失', stillThere === false, J({ stillThere }))
}

/**
 * BR：全局拖拽导入。
 *
 * 四条只断拖拽链路本身：蒙版随 `dragenter` 挂载、`dragleave`（拖出窗口）后卸载、
 * 真实 `.lrc` 落地后歌词列表被替换、不支持的扩展名给 toast。
 *
 * 全部用页面内注入 `DragEvent` 模拟，不依赖真实文件系统拖拽（CDP 也做不到）。
 * 注意 React 18 的 `setState` 是异步的，注入后必须留一帧再读 DOM，
 * 同帧读到的必然是旧值（任务书里的同步探针会误判为 false）。
 */
async function testBR(cdp, checks) {
  // BR.a 冒烟：dragenter 后蒙版出现
  const enter = await ev(
    cdp,
    `(async function(){
      try {
        var dt = new DataTransfer();
        dt.items.add(new File(['a'], 'a.lrc'));
        document.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
        // 等 setState 提交并完成一帧渲染
        await new Promise(function (r) { setTimeout(r, 80); });
        return { ok: true, hasMask: document.querySelector('[data-drop-mask]') !== null };
      } catch (e) {
        return { ok: false, err: String(e) };
      }
    })()`,
  )
  assert(
    checks,
    'BR.a dragenter 后出现全屏拖拽蒙版',
    enter.ok === true && enter.hasMask === true,
    J(enter),
  )

  // BR.b 拖出窗口（relatedTarget 为 null）→ 蒙版卸载
  // 自带一次 dragenter，不依赖 BR.a 残留的计数器，单条可独跑
  const leave = await ev(
    cdp,
    `(async function(){
      try {
        var dt = new DataTransfer();
        dt.items.add(new File(['a'], 'a.lrc'));
        document.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
        await new Promise(function (r) { setTimeout(r, 80); });
        var shown = document.querySelector('[data-drop-mask]') !== null;
        document.dispatchEvent(new DragEvent('dragleave', { relatedTarget: null, bubbles: true }));
        await new Promise(function (r) { setTimeout(r, 80); });
        return { shown: shown, hasMask: document.querySelector('[data-drop-mask]') !== null };
      } catch (e) {
        return { ok: false, err: String(e) };
      }
    })()`,
  )
  assert(
    checks,
    'BR.b 拖出窗口（relatedTarget 为 null）后蒙版从 DOM 消失',
    leave.shown === true && leave.hasMask === false,
    J(leave),
  )

  // BR.c 真实 .lrc drop → 歌词列表被替换（默认 demo 5 行 → 2 行），蒙版同时消失
  const before = await ev(cdp, `document.querySelectorAll('[data-lyric-block]').length`)
  const drop = await ev(
    cdp,
    `(async function(){
      try {
        var dt = new DataTransfer();
        dt.items.add(new File(['[00:01.00]第一行\\n[00:02.00]第二行'], 'drop.lrc', { type: 'text/plain' }));
        document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
        // 解码 → 解析 → 导入是异步链路：轮询等行数变化，不拿固定时长赌时序
        var deadline = Date.now() + 2000;
        while (Date.now() < deadline) {
          await new Promise(function (r) { setTimeout(r, 50); });
          if (document.querySelectorAll('[data-lyric-block]').length !== ${before}) break;
        }
        var blocks = document.querySelectorAll('[data-lyric-block]');
        var texts = [];
        for (var i = 0; i < blocks.length; i++) texts.push((blocks[i].textContent || '').trim());
        return {
          rows: blocks.length,
          hasFirst: texts.join('|').indexOf('第一行') >= 0,
          hasMask: document.querySelector('[data-drop-mask]') !== null
        };
      } catch (e) {
        return { ok: false, err: String(e) };
      }
    })()`,
  )
  assert(
    checks,
    'BR.c 拖入 .lrc 后歌词列表被替换（行数变化且含「第一行」），蒙版消失',
    drop.rows !== before && drop.hasFirst === true && drop.hasMask === false,
    J({ before, ...drop }),
  )

  // BR.d 不支持的扩展名 → toast 拦截，不触碰文档
  const bad = await ev(
    cdp,
    `(async function(){
      try {
        var dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'a.png', { type: 'image/png' }));
        document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
        await new Promise(function (r) { setTimeout(r, 120); });
        var t = document.querySelector('[role="status"]');
        return {
          text: t === null ? '' : (t.textContent || ''),
          rows: document.querySelectorAll('[data-lyric-block]').length
        };
      } catch (e) {
        return { ok: false, err: String(e) };
      }
    })()`,
  )
  assert(
    checks,
    'BR.d 拖入 .png 被拦截并提示「不支持的文件格式」，文档行数不变',
    bad.text.indexOf('不支持的文件格式') >= 0 && bad.rows === drop.rows,
    J({ importedRows: drop.rows, ...bad }),
  )
}

/**
 * BS：移动端底部抽屉（`BottomSheet` 多档吸附 + 去遮罩）。
 *
 * 三条断言：打开后无遮罩且出现「收起」按钮；向下拖到底部松手即关闭；
 * 先拖回全展开再拖 300px，未到关闭阈值时松手吸附到三档之一
 * （用面板 `rect.top` 与页面内现算档位比对）。
 * 面板打开时默认吸附「时间轴卡片底边」档，故吸附断言前先补偿回 0 档。
 * 拖拽必须走 CDP 真实鼠标事件（见 `dragSheetDown`），合成事件无法驱动 `setPointerCapture`。
 */
async function testBS(cdp, checks) {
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

/**
 * 移动端操作面板：按钮集合 / 速率档位切换 / 音量互斥展开 / 工具栏置顶 / 拖到底关闭。
 *
 * 只断结构与文案（含展开层几何）：播放、打轴的真实副作用由其它组覆盖；
 * 缩放入口已随面板改版删除，旧 zoom-in / zoom-out 断言作废（正当红字）。
 */
async function testBT(cdp, checks) {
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

/**
 * 移动端高度分割线：窄屏存在 / 初始 58% / 拖拽实时改高度 / 双向 20% 夹紧 / 桌面不渲染。
 *
 * 视口与 BS / BT 一致（375x667）。所有高度都换算成主内容列（`section`）高度的
 * 比例断言——分割线只在本列内部重新分配高度，用屏幕高度算会引入 header /
 * 工具栏高度差。
 */
async function testBU(cdp, checks) {
  const NARROW = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }
  const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }

  /** 读一次几何：上区 / 主内容列 / 歌词面板高度，以及分割线是否存在。 */
  const readGeom = () =>
    ev(
      cdp,
      `(function(){
        var top = document.querySelector('[data-column-top]');
        var splitter = document.querySelector('[data-column-splitter]');
        var section = top === null ? null : top.parentElement;
        var h2s = document.querySelectorAll('h2');
        var panel = null;
        for (var i = 0; i < h2s.length; i++) {
          if ((h2s[i].textContent || '').trim() === '歌词块') {
            // PanelFrame 根节点是 div，header 的父节点即面板根
            panel = h2s[i].closest('header').parentElement;
            break;
          }
        }
        return {
          hasTop: top !== null,
          topH: top === null ? null : top.getBoundingClientRect().height,
          sectionH: section === null ? null : section.clientHeight,
          panelH: panel === null ? null : panel.getBoundingClientRect().height,
          hasSplitter: splitter !== null,
          splitterH: splitter === null ? 0 : splitter.getBoundingClientRect().height
        };
      })()`,
    )

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
    // 等 matchMedia change → React 换成窄屏结构（播放条入列 + 分割线）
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
      'BU.c 初始上区占比 ≈ 58%（±0.05）',
      Math.abs(ratio0 - 0.58) <= 0.05,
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
    // 向下猛拖：同样连拖三次，验证下区仍保留 20%
    for (let i = 0; i < 3; i += 1) await dragSplitter(cdp, 240)
    const afterMax = await readGeom()
    const minH = afterUp.sectionH * 0.2
    const panelLimit = afterMax.sectionH * 0.2
    assert(
      checks,
      'BU.e 双向猛拖：上区锁在 20%，歌词面板也保留 ≥ 20%（±8）',
      up !== null &&
        up.dragged === true &&
        Math.abs(afterUp.topH - minH) <= 8 &&
        afterMax.panelH >= panelLimit - 8,
      J({
        upTopH: Math.round(afterUp.topH * 100) / 100,
        minH: Math.round(minH * 100) / 100,
        panelH: Math.round(afterMax.panelH * 100) / 100,
        panelLimit: Math.round(panelLimit * 100) / 100,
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
  }
}

/**
 * BV · 移动端日志抽屉接入真实 LogPanel（375×667）。
 *
 * 覆盖：真实面板替换占位 / 单一滚动容器 / 表头固定 / 触屏尺寸 /
 * 筛选弹层完整可见且遮罩只盖面板（不受抽屉 transform 捕获）/ 30vh 档列表不塌陷。
 */
async function testBV(cdp, checks) {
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
      `document.querySelector('[data-operation-panel]') !== null && document.querySelector('[data-log-variant="sheet"]') === null`,
      2000,
      '操作抽屉替换日志抽屉',
    )
    const switched = await ev(
      cdp,
      `(function(){
        return {
          logGone: document.querySelector('[data-log-variant="sheet"]') === null,
          opPanel: document.querySelector('[data-operation-panel]') !== null,
          sheets: document.querySelectorAll('[data-sheet-panel]').length
        };
      })()`,
    )
    assert(
      checks,
      'BV.g 底栏按钮二次点击收起：再点日志移除面板 / 第三次重开仍全展开（top 误差 <=1px）/ 日志开着点操作只留操作面板',
      firstTop !== null &&
        closedByButton === true &&
        reopenedTop !== null &&
        Math.abs(reopenedTop - firstTop) <= 1 &&
        switched.logGone === true &&
        switched.opPanel === true &&
        switched.sheets === 1,
      J({ firstTop, closedByButton, reopenedTop, switched }),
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

    // 从「操作」抽屉切回日志抽屉（defaultStop = full），取得全展开基准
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
    const rowL = await clickLyricRow(sl0, visibleForStamp)
    const cursorAfterRowL = await ev(cdp, '__lrc.wordCursor()')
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

// BW：移动端触屏手势（单指平移 / 滑条命中区 / 双指捏合 / 页面不缩放 / 桌面零变化）
async function testBW(cdp, checks) {
  const NARROW = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }
  const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }
  const WAVE_RECT = `(function(){
    var el = document.querySelector('[data-waveform-layer]');
    if (el === null) return null;
    var r = el.getBoundingClientRect();
    return {
      left: r.left, top: r.top, width: r.width, height: r.height,
      cx: r.left + r.width / 2, cy: r.top + r.height / 2
    };
  })()`

  // 歌词块栏内的空白命中点（不在块 / 按钮 / 滚动条上）——网格扫描，避开播放头等覆盖层
  const LYRIC_BLANK = `(function(){
    var track = document.querySelector('[data-lyric-track]');
    if (track === null) return null;
    var r = track.getBoundingClientRect();
    var xMin = r.left + 120, xMax = r.right - 20;
    var yMin = r.top + 8, yMax = r.bottom - 8;
    if (xMax <= xMin || yMax <= yMin) return null;
    var cols = 16, rows = 6;
    for (var row = 0; row < rows; row++) {
      for (var col = 0; col < cols; col++) {
        var x = xMin + ((xMax - xMin) * col) / (cols - 1);
        var y = yMin + ((yMax - yMin) * row) / (rows - 1);
        var el = document.elementFromPoint(x, y);
        if (el === null) continue;
        if (el.closest('[data-lyric-block]')) continue;
        if (el.closest('button')) continue;
        if (el.closest('[data-timeline-scrollbar]')) continue;
        if (!el.closest('[data-lyric-track]')) continue;
        return { x: Math.round(x), y: Math.round(y) };
      }
    }
    return null;
  })()`

  /** 等触屏惯性收敛（连续 3 次采样位移 < 0.5ms），避免上一个子用例的惯性污染下一个。 */
  async function settleView(cdp, maxMs = 2500) {
    let last = null
    let stable = 0
    const t0 = Date.now()
    while (Date.now() - t0 < maxMs) {
      const v = await viewStart(cdp)
      if (last !== null && Math.abs(v - last) < 0.5) {
        stable += 1
        if (stable >= 3) return v
      } else {
        stable = 0
      }
      last = v
      await sleep(70)
    }
    return last
  }

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
    await sleep(250)
    await setupAudio(cdp)

    const wave = await ev(cdp, WAVE_RECT)
    if (wave === null) throw new Error('no [data-waveform-layer]')
    // 任务书要求：回报 375×667 下波形层可点高度实测值（<40px 先报，不自行扩到歌词轨）
    console.log(`  [INFO] BW 375×667 [data-waveform-layer] 可点高度 = ${Math.round(wave.height)}px`)
    const tx = Math.round(wave.cx)
    const ty = Math.round(wave.cy)

    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await sleep(120)

    // BW.a / BW.b：单指横拖波形（向左 → viewStart 增大；本轮方向取反后与滚动条拇指相反），3 次 move 逐次采样
    const aSetup = await setView(cdp, 0, 6000)
    const ppms0 = aSetup.info.pixelsPerMs
    const a0 = await viewStart(cdp)
    const aSamples = []
    await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
    for (let i = 1; i <= 3; i += 1) {
      await touchMove(cdp, [{ x: tx - 30 * i, y: ty, id: 1 }])
      aSamples.push(await viewStart(cdp))
    }
    await touchEnd(cdp)
    await sleep(120)
    const a1 = await viewStart(cdp)
    const aEff = aSamples.filter((v, i) => v > (i === 0 ? a0 : aSamples[i - 1]) + 0.5).length
    assert(
      checks,
      'BW.a 触摸横拖波形 → viewStartMs 位移 ≥ 40px 等效，且 3 次 move 中 ≥2 次生效',
      aEff >= 2 && (a1 - a0) * ppms0 >= 40,
      `eff=${aEff}, dxPx=${((a1 - a0) * ppms0).toFixed(1)}`,
    )
    const aInfo = await viewGeom(cdp)
    assert(
      checks,
      'BW.b 触摸横拖波形不改 pixelsPerMs（纯平移）',
      Math.abs(aInfo.pixelsPerMs - ppms0) / ppms0 <= 0.01,
      `${ppms0} -> ${aInfo.pixelsPerMs}`,
    )

    // BW.c：触摸拖拇指 → 位移达「手指距离 ÷ factor」的 80% 以上
    await settleView(cdp)
    const cSetup = await setView(cdp, 0, 6000)
    const c0 = await viewStart(cdp)
    const cInfo = cSetup.info
    const factor = Math.min(1, cInfo.viewportWidthPx / (cInfo.durationMs * cInfo.pixelsPerMs))
    const th = await ev(cdp, '__lrc.scrollbarThumbRect()')
    if (th === null) throw new Error('no scrollbar thumb')
    const hx = Math.round(th.x)
    const hy = Math.round(th.y)
    await touchStart(cdp, [{ x: hx, y: hy, id: 1 }])
    for (let i = 1; i <= 3; i += 1) {
      await touchMove(cdp, [{ x: hx + 20 * i, y: hy, id: 1 }])
    }
    await touchEnd(cdp)
    await sleep(120)
    const c1 = await viewStart(cdp)
    const cScrollPx = (c1 - c0) * cInfo.pixelsPerMs
    const cExpectPx = 60 / factor
    assert(
      checks,
      'BW.c 触摸拖拇指 → 滚动位移达「距离 ÷ factor」的 80% 以上（修复前只走 16px 且 cancel）',
      factor > 0 && factor < 1 && cScrollPx >= cExpectPx * 0.8,
      `scrollPx=${cScrollPx.toFixed(1)} / expect=${cExpectPx.toFixed(1)} (factor=${factor.toFixed(4)})`,
    )

    // BW.d：双指距离 60 → 120（2×）→ pixelsPerMs 2×（容差 ±10%）
    const dSetup = await setView(cdp, 0, 6000)
    const dP0 = dSetup.info.pixelsPerMs
    await touchStart(cdp, [
      { x: tx - 30, y: ty, id: 1 },
      { x: tx + 30, y: ty, id: 2 },
    ])
    await touchMove(cdp, [
      { x: tx - 40, y: ty, id: 1 },
      { x: tx + 40, y: ty, id: 2 },
    ])
    await touchMove(cdp, [
      { x: tx - 50, y: ty, id: 1 },
      { x: tx + 50, y: ty, id: 2 },
    ])
    await touchMove(cdp, [
      { x: tx - 60, y: ty, id: 1 },
      { x: tx + 60, y: ty, id: 2 },
    ])
    await sleep(80)
    const dP1 = (await viewGeom(cdp)).pixelsPerMs
    // 页面缩放会改 visualViewport.scale / innerWidth，必须在双指仍按下时读取
    const viewport = await ev(
      cdp,
      `({ scale: window.visualViewport ? window.visualViewport.scale : null, innerWidth: window.innerWidth })`,
    )
    await touchEnd(cdp)
    await sleep(120)
    const dRatio = dP1 / dP0
    assert(
      checks,
      'BW.d 双指距离 2× → pixelsPerMs 2×（容差 ±10%）',
      dRatio >= 1.8 && dRatio <= 2.2,
      `ratio=${dRatio.toFixed(3)} (${dP0} -> ${dP1})`,
    )
    assert(
      checks,
      'BW.e 捏合后页面未缩放：visualViewport.scale === 1 且 innerWidth === 375',
      viewport !== null && viewport.scale === 1 && viewport.innerWidth === 375,
      J(viewport),
    )

    // ---- BW.g ~ BW.k：歌词空白热区 / 方向 / 速度惯性 / 打断 / 轻点清空选中 ----
    // 页面侧采样探针：只记录 touch pointermove 的 clientX / timeStamp，供判速数字复算（不动业务逻辑）
    await ev(
      cdp,
      `(function(){
        window.__bwSamples = [];
        window.__bwRecord = function(e){
          if (e.pointerType !== 'touch') return;
          window.__bwSamples.push({ x: e.clientX, t: e.timeStamp });
          if (window.__bwSamples.length > 40) window.__bwSamples.shift();
        };
        document.addEventListener('pointermove', window.__bwRecord, true);
        document.addEventListener('pointerdown', function(e){
          if (e.pointerType === 'touch') window.__bwSamples = [];
        }, true);
      })()`,
    )
    const bwSamples = () => ev(cdp, 'window.__bwSamples || []')
    /** 用页面侧样本复算最近两帧的手指速度（px/ms，与业务判速同源）。 */
    const lastVelocity = (list) => {
      if (!Array.isArray(list) || list.length < 2) return 0
      const a = list[list.length - 2]
      const b = list[list.length - 1]
      return b.t === a.t ? 0 : (b.x - a.x) / (b.t - a.t)
    }

    // BW.g：歌词块栏空白横拖 80px → 视口位移 ≥ 60px 等效，且选中状态不变
    await settleView(cdp)
    const gSetup = await setView(cdp, 0, 6000)
    const gPpms = gSetup.info.pixelsPerMs
    await ev(cdp, '__lrc.store.getState().selectLine(__lrc.ids()[0])')
    await sleep(80)
    const gSel0 = await ev(cdp, '__lrc.sel()')
    const gBlank = await ev(cdp, LYRIC_BLANK)
    if (gBlank === null) throw new Error('no blank point in [data-lyric-track]')
    const g0 = await viewStart(cdp)
    await touchStart(cdp, [{ x: gBlank.x, y: gBlank.y, id: 1 }])
    for (let i = 1; i <= 4; i += 1) {
      await touchMove(cdp, [{ x: gBlank.x - 20 * i, y: gBlank.y, id: 1 }])
    }
    await touchEnd(cdp)
    await sleep(120)
    const g1 = await viewStart(cdp)
    const gSel1 = await ev(cdp, '__lrc.sel()')
    const gDxPx = Math.abs(g1 - g0) * gPpms
    const gSelSame =
      gSel0.lineIds.join(',') === gSel1.lineIds.join(',') && gSel1.lineIds.length === 1
    assert(
      checks,
      'BW.g 歌词块栏空白横拖 80px → 视口位移 ≥ 60px 等效，且选中不变',
      gDxPx >= 60 && gSelSame,
      `dxPx=${gDxPx.toFixed(1)}, sel=${gSel0.lineIds.join(',')} -> ${gSel1.lineIds.join(',') || '(empty)'}`,
    )

    // BW.h：方向取反 —— 向左拖（dx<0）→ startMs 增大
    await settleView(cdp)
    await setView(cdp, 0, 6000)
    const h0 = await viewStart(cdp)
    await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
    await touch(cdp, 'touchMove', [{ x: tx - 40, y: ty, id: 1 }])
    await sleep(50)
    const hMid = await viewStart(cdp)
    await touch(cdp, 'touchMove', [{ x: tx - 80, y: ty, id: 1 }])
    await sleep(50)
    const h1 = await viewStart(cdp)
    await touchEnd(cdp)
    assert(
      checks,
      'BW.h 手指左滑（dx<0）→ startMs 增大（方向与滚动条拇指相反）',
      hMid > h0 + 0.5 && h1 > hMid + 0.5,
      `${Math.round(h0)} -> ${Math.round(hMid)} -> ${Math.round(h1)}`,
    )

    // BW.i：惯性 —— 快甩 3 次（两帧各 -60px、间隔 16ms）vs 慢拖 1 次（同样 120px、间隔 200ms）
    const iSetup = await setView(cdp, 0, 6000)
    const ippms = iSetup.info.pixelsPerMs
    const fastExtras = []
    const fastVs = []
    for (let n = 0; n < 3; n += 1) {
      await settleView(cdp)
      await setView(cdp, 0, 6000)
      await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
      await touch(cdp, 'touchMove', [{ x: tx - 60, y: ty, id: 1 }])
      await sleep(16)
      await touch(cdp, 'touchMove', [{ x: tx - 120, y: ty, id: 1 }])
      await sleep(16)
      const samples = await bwSamples()
      await touchEnd(cdp)
      const rel = await viewStart(cdp)
      await sleep(400)
      const fin = await viewStart(cdp)
      fastExtras.push((fin - rel) * ippms)
      fastVs.push(lastVelocity(samples))
      console.log(
        `  [INFO] BW.i 快甩#${n + 1} v=${fastVs[n].toFixed(2)}px/ms 额外位移=${fastExtras[n].toFixed(1)}px`,
      )
    }
    await settleView(cdp)
    await setView(cdp, 0, 6000)
    await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
    await touch(cdp, 'touchMove', [{ x: tx - 60, y: ty, id: 1 }])
    await sleep(200)
    await touch(cdp, 'touchMove', [{ x: tx - 120, y: ty, id: 1 }])
    await sleep(200)
    const slowSamples = await bwSamples()
    await touchEnd(cdp)
    const iSlowRel = await viewStart(cdp)
    await sleep(400)
    const iSlowFin = await viewStart(cdp)
    const slowExtraPx = (iSlowFin - iSlowRel) * ippms
    console.log(
      `  [INFO] BW.i 慢拖 v=${lastVelocity(slowSamples).toFixed(2)}px/ms 额外位移=${slowExtraPx.toFixed(1)}px`,
    )
    assert(
      checks,
      'BW.i 快甩额外位移 > 20px（3 次），慢拖额外位移 < 8px',
      fastExtras.every((px) => px > 20) && slowExtraPx < 8,
      `fast=[${fastExtras.map((px) => px.toFixed(1)).join(', ')}], slow=${slowExtraPx.toFixed(1)}, v=[${fastVs.map((v) => v.toFixed(2)).join(', ')}]`,
    )

    // BW.j：甩动中第二次 pointerdown → 惯性立刻停
    await settleView(cdp)
    await setView(cdp, 0, 6000)
    const jPpms = (await viewGeom(cdp)).pixelsPerMs
    await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
    await touch(cdp, 'touchMove', [{ x: tx - 60, y: ty, id: 1 }])
    await sleep(16)
    await touch(cdp, 'touchMove', [{ x: tx - 120, y: ty, id: 1 }])
    await sleep(16)
    await touchEnd(cdp)
    await sleep(80)
    await touchStart(cdp, [{ x: tx, y: ty, id: 1 }])
    const j0 = await viewStart(cdp)
    await sleep(150)
    const j1 = await viewStart(cdp)
    await touchEnd(cdp)
    const jPx = Math.abs(j1 - j0) * jPpms
    assert(checks, 'BW.j 甩动中再次按下 → 惯性立刻停（前后读数差 < 2px）', jPx < 2, `dxPx=${jPx.toFixed(2)}`)

    // BW.k：轻点歌词空白 → 选中被清空（回归保护，防止 click 守卫误吞轻点）
    await settleView(cdp)
    await setView(cdp, 0, 6000)
    const kBlank = await ev(cdp, LYRIC_BLANK)
    if (kBlank === null) throw new Error('no blank point in [data-lyric-track]')
    await ev(cdp, '__lrc.store.getState().selectLine(__lrc.ids()[0])')
    await sleep(80)
    const kSel0 = await ev(cdp, '__lrc.sel()')
    await touchStart(cdp, [{ x: kBlank.x, y: kBlank.y, id: 1 }])
    await touchEnd(cdp)
    await sleep(150)
    const kSel1 = await ev(cdp, '__lrc.sel()')
    assert(
      checks,
      'BW.k 轻点歌词空白 → 选中被清空',
      kSel0.lineIds.length === 1 && kSel1.lineIds.length === 0,
      `sel=${kSel0.lineIds.join(',')} -> ${kSel1.lineIds.join(',') || '(empty)'}`,
    )

    // BW.f：桌面零变化 —— 鼠标横拖波形不动视口（先关掉触摸模拟，避免鼠标被转成触摸）
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await sleep(120)
    await setView(cdp, 0, 6000)
    const f0 = await viewStart(cdp)
    await mouse(cdp, 'mousePressed', tx, ty, { buttons: 1 })
    await sleep(30)
    await mouse(cdp, 'mouseMoved', tx - 30, ty, { buttons: 1, button: 'left' })
    await sleep(30)
    await mouse(cdp, 'mouseMoved', tx - 60, ty, { buttons: 1, button: 'left' })
    await sleep(30)
    await mouse(cdp, 'mouseReleased', tx - 60, ty, { buttons: 0 })
    await sleep(120)
    const f1 = await viewStart(cdp)
    assert(checks, 'BW.f 鼠标横拖波形不改 viewStartMs（桌面零变化）', Math.abs(f1 - f0) <= 1, `${f0} -> ${f1}`)
  } finally {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
    await sleep(100)
    await reset(cdp)
  }
}

/** `mm:ss.mmm` → 毫秒；解析失败返回 null（仅测试内使用）。 */
function timecodeMs(text) {
  const m = /^(\d+):(\d{2})\.(\d{3})$/.exec(String(text == null ? '' : text).trim())
  if (!m) return null
  return (Number(m[1]) * 60 + Number(m[2])) * 1000 + Number(m[3])
}

// BX. 歌词列表行首多选框 + 表头全选（桌面 / 移动共用同一组件）
async function testBX(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [v0, v1, v2, v3] = ids
  const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }
  const NARROW = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }

  // BX.a 初始三字段空、表头 unchecked / 非 indeterminate
  const selA = await ev(cdp, '__lrc.sel()')
  const headA = await ev(cdp, '__lrc.selectAllState()')
  assert(
    checks,
    'BX.a 初始三字段空、表头 unchecked / 非 indeterminate',
    selA.lineIds.length === 0 && selA.activeLineId === null && selA.anchorLineId === null &&
      headA !== null && headA.checked === false && headA.indeterminate === false,
    J({ selA, headA }),
  )

  // BX.b 光标在 v0（lineIds 空）：点第 2 行 checkbox 只新增 v1，active/anchor 仍是 v0
  await ev(cdp, `__lrc.store.getState().setCursorOnly(${J(v0)})`)
  await sleep(30)
  await ev(cdp, `__lrc.clickLineCheckbox(${J(v1)})`)
  await sleep(30)
  const selB = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BX.b 勾第 2 行 → lineIds=[v1]、active/anchor 仍 v0',
    eq(selB.lineIds, [v1]) && selB.activeLineId === v0 && selB.anchorLineId === v0,
    J(selB),
  )

  // BX.c 再勾第 4 行 → [v1,v3]、active 仍 v0、表头 indeterminate
  await ev(cdp, `__lrc.clickLineCheckbox(${J(v3)})`)
  await sleep(30)
  const selC = await ev(cdp, '__lrc.sel()')
  const headC = await ev(cdp, '__lrc.selectAllState()')
  assert(
    checks,
    'BX.c 再勾第 4 行 → [v1,v3]、active 仍 v0、表头 indeterminate',
    eq(selC.lineIds, [v1, v3]) && selC.activeLineId === v0 &&
      headC.checked === false && headC.indeterminate === true,
    J({ selC, headC }),
  )

  // BX.d 点表头 → lineIds 与可见行逐项相等、表头 checked、active 保留
  await ev(cdp, '__lrc.clickSelectAll()')
  await sleep(40)
  const selD = await ev(cdp, '__lrc.sel()')
  const headD = await ev(cdp, '__lrc.selectAllState()')
  const visD = await ev(cdp, '__lrc.visibleIds()')
  assert(
    checks,
    'BX.d 点表头 → lineIds=可见行、checked=true、active 保留',
    eq(selD.lineIds, visD) && selD.activeLineId === v0 && headD.checked === true && headD.indeterminate === false,
    J({ selD, headD, visD }),
  )

  // BX.e 再点表头 → 三字段全空、表头回 unchecked
  await ev(cdp, '__lrc.clickSelectAll()')
  await sleep(40)
  const selE = await ev(cdp, '__lrc.sel()')
  const headE = await ev(cdp, '__lrc.selectAllState()')
  assert(
    checks,
    'BX.e 再点表头 → 三字段全空、回 unchecked',
    selE.lineIds.length === 0 && selE.activeLineId === null && selE.anchorLineId === null &&
      headE.checked === false && headE.indeterminate === false,
    J({ selE, headE }),
  )

  // BX.f active=null（上一步已清空）时勾一行 → active/anchor 落到该行
  await ev(cdp, `__lrc.clickLineCheckbox(${J(v2)})`)
  await sleep(30)
  const selF = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BX.f active=null 时勾一行 → active/anchor 落到该行',
    eq(selF.lineIds, [v2]) && selF.activeLineId === v2 && selF.anchorLineId === v2,
    J(selF),
  )

  // BX.g 勾 2 行 + Delete → 一条 remove-line（scope 2 行），一次撤销复原
  await ev(cdp, '__lrc.clearSel()')
  await sleep(20)
  await ev(cdp, `__lrc.clickLineCheckbox(${J(v0)})`)
  await ev(cdp, `__lrc.clickLineCheckbox(${J(v1)})`)
  await sleep(30)
  const nG0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  await sleep(60)
  const nG1 = await ev(cdp, '__lrc.logLen()')
  const lastG = await ev(cdp, '__lrc.last()')
  const visG = await ev(cdp, '__lrc.visibleIds()')
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(60)
  const visG2 = await ev(cdp, '__lrc.visibleIds()')
  assert(
    checks,
    'BX.g 勾 2 行 + Delete → 1 条 remove-line / scope 2 行 / 一次撤销复原',
    nG1 === nG0 + 1 && lastG !== null && lastG.kind === 'remove-line' &&
      eq(lastG.scope.lineIds.slice().sort(), [v0, v1].sort()) &&
      !visG.includes(v0) && !visG.includes(v1) && visG2.includes(v0) && visG2.includes(v1),
    `${nG0}->${nG1} ${J(lastG)} 删除后=${J(visG)} 撤销后=${J(visG2)}`,
  )

  // BX.h 全选 + Delete → 一条 remove-line 删 N 行，一次撤销全复原
  const visH = await ev(cdp, '__lrc.visibleIds()')
  await ev(cdp, '__lrc.clearSel()')
  await ev(cdp, '__lrc.clickSelectAll()')
  await sleep(40)
  const nH0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  await sleep(80)
  const nH1 = await ev(cdp, '__lrc.logLen()')
  const lastH = await ev(cdp, '__lrc.last()')
  const visHAfter = await ev(cdp, '__lrc.visibleIds()')
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(80)
  const visHUndo = await ev(cdp, '__lrc.visibleIds()')
  assert(
    checks,
    'BX.h 全选 + Delete → 1 条 remove-line 删 N 行、一次撤销全复原',
    nH1 === nH0 + 1 && lastH !== null && lastH.kind === 'remove-line' &&
      eq(lastH.scope.lineIds.slice().sort(), visH.slice().sort()) &&
      visHAfter.length === 0 && eq(visHUndo.slice().sort(), visH.slice().sort()),
    `${nH0}->${nH1} scope=${J(lastH && lastH.scope.lineIds)} 删除后=${J(visHAfter)} 撤销后=${J(visHUndo)}`,
  )

  // BX.i 窄屏 375：checkbox 热区 ≥24×24、行高与桌面一致、文本不溢出
  // 行高取无字级 chip 的行（v1）：带 chip 的行在窄屏会换行，高度本来就会变，不能当基准
  const h0 = await ev(cdp, `__lrc.lineRowRect(${J(v1)}).height`)
  await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
  await sleep(320)
  const h1 = await ev(cdp, `__lrc.lineRowRect(${J(v1)}).height`)
  const boxI = await ev(cdp, `__lrc.lineCheckboxRect(${J(v1)})`)
  const mI0 = await ev(cdp, `__lrc.rowTextMetrics(${J(v0)})`)
  const mI3 = await ev(cdp, `__lrc.rowTextMetrics(${J(v3)})`)
  assert(
    checks,
    'BX.i 窄屏 375：热区 ≥24×24、行高不变、文本 scrollWidth ≤ clientWidth+1',
    boxI !== null && boxI.width >= 24 && boxI.height >= 24 &&
      Math.abs(h1 - h0) < 0.01 &&
      mI0 !== null && mI0.scrollWidth <= mI0.clientWidth + 1 &&
      mI3 !== null && mI3.scrollWidth <= mI3.clientWidth + 1,
    J({ h0, h1, boxI, mI0, mI3 }),
  )
  await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
  await sleep(320)

  // BX.j 点 checkbox 后焦点停在 checkbox、wordCursor 不被改写
  await ev(cdp, `__lrc.store.getState().setCursorOnly(${J(v0)})`)
  await sleep(30)
  const wcJ0 = await ev(cdp, '__lrc.store.getState().wordCursor')
  const boxJ = await ev(cdp, `__lrc.lineCheckboxRect(${J(v2)})`)
  const jx = Math.round(boxJ.left + boxJ.width / 2)
  const jy = Math.round(boxJ.top + boxJ.height / 2)
  await mouse(cdp, 'mousePressed', jx, jy, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseReleased', jx, jy, { buttons: 0 })
  await sleep(80)
  const focusedJ = await ev(cdp, `__lrc.focusIsLineCheckbox(${J(v2)})`)
  const wcJ1 = await ev(cdp, '__lrc.store.getState().wordCursor')
  const selJ = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BX.j 点 checkbox 后焦点停在 checkbox、wordCursor 未改',
    focusedJ === true && eq(wcJ0, wcJ1) && selJ.lineIds.includes(v2),
    J({ focusedJ, wcJ0, wcJ1, selJ }),
  )

  // BX.k 结构锁：每个 li 恰好 1 个 role=button
  const roleCounts = await ev(
    cdp,
    `(${J(ids)}).map(function (id) { return __lrc.roleButtonCount(id) })`,
  )
  assert(
    checks,
    'BX.k 每个 li 恰好 1 个 [role=button]',
    roleCounts.every((count) => count === 1),
    J(roleCounts),
  )

  // BX.l 列表滚到底后全选框仍在原位、且命中测试通过（不在滚动容器内、未被盖住）
  for (let index = 0; index < 20; index += 1) {
    await ev(cdp, `__lrc.addBlank('铺满${index}')`)
  }
  await sleep(260)
  const info0 = await ev(cdp, '__lrc.panelScrollInfo()')
  const boxL0 = await ev(cdp, '__lrc.selectAllRect()')
  await ev(cdp, '__lrc.setPanelScrollTop(1000000)')
  await sleep(140)
  const info1 = await ev(cdp, '__lrc.panelScrollInfo()')
  const boxL1 = await ev(cdp, '__lrc.selectAllRect()')
  const hitL = await ev(cdp, '__lrc.selectAllHitTest()')
  assert(
    checks,
    'BX.l 滚到底后全选框 top 不变（±1）、中心 elementFromPoint 命中自身',
    info0 !== null && info1 !== null && info0.maxTop > 20 &&
      Math.abs(info1.scrollTop - info0.maxTop) <= 1 &&
      boxL0 !== null && boxL1 !== null && Math.abs(boxL1.top - boxL0.top) <= 1 && hitL === true,
    J({ info0, info1, boxL0, boxL1, hitL }),
  )
  await ev(cdp, '__lrc.setPanelScrollTop(0)')
  await sleep(80)

  // BX.m 窄屏 375：标题行不溢出、标题与全选框不重叠
  await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
  await sleep(320)
  const headM = await ev(cdp, '__lrc.panelHeaderMetrics()')
  assert(
    checks,
    'BX.m 窄屏 375 标题行不溢出、标题与全选框不重叠',
    headM !== null && headM.scrollWidth <= headM.clientWidth + 1 &&
      headM.title !== null && headM.overlap === false,
    J(headM),
  )
  await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
  await sleep(320)

  // BX.n 行首间距归零：label 右边到序号左边 ≤1px、序号宽 17.5~18.5px
  // 取样行与 BX.i 一致（v1），避免与行高基准口径冲突
  const leadN = await ev(cdp, `__lrc.rowLeadMetrics(${J(v1)})`)
  assert(
    checks,
    'BX.n 行首 label 与序号间距 ≤1px、序号宽 17.5~18.5px',
    leadN !== null && leadN.indexLeft - leadN.labelRight <= 1 && leadN.indexLeft - leadN.labelRight >= -1 &&
      leadN.indexWidth >= 17.5 && leadN.indexWidth <= 18.5,
    J(leadN),
  )

  // BX.o 行首多选框 / 序号 / 时间戳 / 歌词主文本四者垂直中线对齐（同一行；取样行同 BX.n）
  const alignO = await ev(cdp, `__lrc.rowLeadAlignMetrics(${J(v1)})`)
  const centersO =
    alignO === null
      ? []
      : [alignO.checkboxCenterY, alignO.indexCenterY, alignO.timeCenterY, alignO.lyricCenterY]
  const spreadO = centersO.length === 4 ? Math.max(...centersO) - Math.min(...centersO) : Number.NaN
  assert(
    checks,
    'BX.o 行首多选框 / 序号 / 时间戳 / 歌词主文本垂直中线差 ≤ 1px',
    Number.isFinite(spreadO) && spreadO <= 1,
    J({ spreadO, alignO }),
  )
}

// BY. 拖拽中块内 / 列表时间戳实时跟随位移（只写 DOM 文本，零 React 重渲染）
async function testBY(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2] = ids
  const settings0 = await ev(cdp, '__lrc.settings()')
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(1500 * ppms)
  const times0 = await ev(cdp, `__lrc.times(${J(l1)})`)
  const base = times0[0]
  const expectDelta = Math.round(dx / ppms)

  try {
    await ev(cdp, '__lrc.updateSettings({ snapEnabled: false })')
    await sleep(40)

    // BY.a 拖拽中（松手前）块内与列表时间码同值 = 原值 + delta
    let midBlockA = null
    let midRowA = null
    await dragBlock(cdp, l1, dx, async () => {
      midBlockA = await ev(cdp, `__lrc.previewText(${J(l1)})`)
      midRowA = await ev(cdp, `__lrc.rowFirstTime(${J(l1)})`)
    })
    const msA = timecodeMs(midBlockA)
    assert(
      checks,
      'BY.a 拖拽中块内与列表时间码同值 = 原值 + delta',
      midBlockA !== null && midBlockA === midRowA && msA !== null &&
        Math.abs(msA - (base + expectDelta)) <= 2,
      `${fmt3(base)} -> ${midBlockA} / ${midRowA}（期望 Δ=${expectDelta}ms）`,
    )

    // BY.b 同一页再拖一次：前进后回到起点 → 文本回原值，无残留
    const baseB = (await ev(cdp, `__lrc.times(${J(l1)})`))[0]
    const pB = await ev(cdp, `__lrc.point(${J(l1)})`)
    const xB = Math.round(pB.x)
    const yB = Math.round(pB.y)
    await mouse(cdp, 'mousePressed', xB, yB, { buttons: 1 })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', xB + dx, yB, { buttons: 1, button: 'left' })
    await sleep(25)
    await mouse(cdp, 'mouseMoved', xB, yB, { buttons: 1, button: 'left' })
    await sleep(30)
    const midBlockB = await ev(cdp, `__lrc.previewText(${J(l1)})`)
    const midRowB = await ev(cdp, `__lrc.rowFirstTime(${J(l1)})`)
    await mouse(cdp, 'mouseReleased', xB, yB, { buttons: 0 })
    await sleep(60)
    assert(
      checks,
      'BY.b 拖拽中换向回原处 → 文本回原值（无残留）',
      midBlockB === fmt3(baseB) && midRowB === fmt3(baseB),
      `${fmt3(baseB)} -> ${midBlockB} / ${midRowB}`,
    )

    // BY.c 松手提交后：块 / 列表都等于文档新值（非预览残留），日志只 +1
    const nC0 = await ev(cdp, '__lrc.logLen()')
    const beforeC = await ev(cdp, `__lrc.times(${J(l1)})`)
    await dragBlock(cdp, l1, dx)
    const afterC = await ev(cdp, `__lrc.times(${J(l1)})`)
    const blockC = await ev(cdp, `__lrc.previewText(${J(l1)})`)
    const rowC = await ev(cdp, `__lrc.rowFirstTime(${J(l1)})`)
    const nC1 = await ev(cdp, '__lrc.logLen()')
    assert(
      checks,
      'BY.c 松手提交 → 块 / 列表 = 文档新值，日志 +1',
      afterC[0] !== beforeC[0] && blockC === fmt3(afterC[0]) && rowC === fmt3(afterC[0]) && nC1 === nC0 + 1,
      `${fmt3(beforeC[0])} -> ${fmt3(afterC[0])} 块=${blockC} 列表=${rowC} log ${nC0}->${nC1}`,
    )

    // BY.d 拖拽中按 Esc → 文本回原值、文档未变（含松手后）
    const nD0 = await ev(cdp, '__lrc.logLen()')
    const beforeD = await ev(cdp, `__lrc.times(${J(l1)})`)
    const pD = await ev(cdp, `__lrc.point(${J(l1)})`)
    const xD = Math.round(pD.x)
    const yD = Math.round(pD.y)
    await mouse(cdp, 'mousePressed', xD, yD, { buttons: 1 })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', xD + dx, yD, { buttons: 1, button: 'left' })
    await sleep(30)
    await keyPress(cdp, 'Escape', 'Escape', 27)
    await sleep(70)
    const blockD = await ev(cdp, `__lrc.previewText(${J(l1)})`)
    const rowD = await ev(cdp, `__lrc.rowFirstTime(${J(l1)})`)
    await mouse(cdp, 'mouseReleased', xD + dx, yD, { buttons: 0 })
    await sleep(70)
    const afterD = await ev(cdp, `__lrc.times(${J(l1)})`)
    const nD1 = await ev(cdp, '__lrc.logLen()')
    assert(
      checks,
      'BY.d 拖拽中 Esc → 文本回原值、文档未变',
      blockD === fmt3(beforeD[0]) && rowD === fmt3(beforeD[0]) && eq(afterD, beforeD) && nD1 === nD0,
      `${fmt3(beforeD[0])} -> ${blockD} / ${rowD}  times=${J(afterD)} log ${nD0}->${nD1}`,
    )

    // BY.e 多选拖 3 块 → 三块各自 = 各自原值 + 同一 delta；列表 3 行同步
    await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: false })')
    await sleep(30)
    await clickBlock(cdp, l0)
    await clickBlock(cdp, l1, MOD.ctrl)
    await clickBlock(cdp, l2, MOD.ctrl)
    const basesE = await ev(
      cdp,
      `({ l0: __lrc.times(${J(l0)})[0], l1: __lrc.times(${J(l1)})[0], l2: __lrc.times(${J(l2)})[0] })`,
    )
    let midE = null
    await dragBlock(cdp, l0, dx, async () => {
      midE = await ev(
        cdp,
        `({ blocks: [__lrc.previewText(${J(l0)}), __lrc.previewText(${J(l1)}), __lrc.previewText(${J(l2)})],
            rows: [__lrc.rowFirstTime(${J(l0)}), __lrc.rowFirstTime(${J(l1)}), __lrc.rowFirstTime(${J(l2)})] })`,
      )
    })
    const expectedE = [basesE.l0 + expectDelta, basesE.l1 + expectDelta, basesE.l2 + expectDelta]
    const sameDelta =
      midE !== null && midE.blocks.every((text, index) => {
        const ms = timecodeMs(text)
        return ms !== null && Math.abs(ms - expectedE[index]) <= 2 && text === midE.rows[index]
      })
    assert(
      checks,
      'BY.e 多选拖 3 块 → 三块 / 三行同 delta 同步',
      sameDelta,
      J({ basesE, expectedE, midE }),
    )
  } finally {
    await ev(
      cdp,
      `__lrc.updateSettings({ snapEnabled: ${settings0.snapEnabled}, confirmMajorChange: ${settings0.confirmMajorChange} })`,
    )
  }
}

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
  ['BU', '移动端高度分割线：初始 58% / 拖拽跟手 / 双向 20% 夹紧 / 桌面不渲染', testBU],
  ['BV', '移动端日志抽屉：真实面板 / 单滚动容器 / 表头固定 / 触屏尺寸 / 筛选弹层与遮罩 / 30vh 不塌陷', testBV],
  ['BW', '移动端触屏手势：波形单指平移 / 滑条拇指拖动 / 双指缩放 / 页面不缩放 / 桌面零变化', testBW],
  ['BX', '歌词列表行首多选框 + 标题行全选（桌面 / 移动共用同一组件）', testBX],
  ['BY', '拖拽中块内 / 列表时间戳实时跟随位移（零 React 重渲染）', testBY],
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
