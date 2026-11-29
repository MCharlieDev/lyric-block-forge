// harness/tests/BJ.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B3），函数体逐字未改。
import { J, ev } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { setView } from '../lib/gestures.mjs'

/**
 * BJ：时间三位毫秒 + 缩小态字卡条横向滚动容器。
 *
 * 覆盖：行级卡片标签 `mm:ss.mmm`、操作日志描述三位毫秒（全局收敛）、
 * 放大态 chip `ss.mmm`、缩小态字卡条溢出后 `scrollWidth > clientWidth`（可滚动但不显滚动条）。
 */
export default async function testBJ(cdp, checks) {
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
