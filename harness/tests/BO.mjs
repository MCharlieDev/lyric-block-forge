// harness/tests/BO.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B4），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, keyPress } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

// BO. 日志头部：全选 / 计数 / 撤销 + Ctrl+Z 接线（2d-1b）
export default async function testBO(cdp, checks) {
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
