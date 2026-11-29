// harness/tests/BR.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B5），函数体逐字未改。
import { J, ev } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'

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
export default async function testBR(cdp, checks) {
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
