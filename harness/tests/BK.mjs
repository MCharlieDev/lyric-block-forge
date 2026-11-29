// harness/tests/BK.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B4），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, keyPress, mouse } from '../lib/app.mjs'
import { setView } from '../lib/gestures.mjs'

/**
 * BK：点行落游标 + 左右键字级微调 + 字卡条死区跟随滚动。
 *
 * 覆盖：缩小态点行体 → 游标落首字（蓝光在字卡条内）、整行拖动不清游标、
 * 有游标时左右键只微调该字（±10ms）且行级不变、超长字卡条按死区跟随滚动。
 */
export default async function testBK(cdp, checks) {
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

  // ---------- BK.b：整行拖动后活动行推进、游标不残留 ----------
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
  // 拖动提交后选区推进到下一可见行；游标随活动行派生，不得残留旧行 l0
  const dragB = await ev(
    cdp,
    `(function(){
       var st=__lrc.store.getState();
       var active=st.selection.activeLineId;
       var words=active?__lrc.wordTimes(active):[];
       return { active: active, words: words, cursor: st.wordCursor };
     })()`,
  )
  const timesAfter = await ev(cdp, `__lrc.times(${J(l0)})`)
  const hasWordTimeB = Array.isArray(dragB.words) && dragB.words.some((t) => t !== null)
  const derivedB =
    dragB.cursor === null
      ? !hasWordTimeB
      : hasWordTimeB && dragB.cursor.lineId === dragB.active && dragB.cursor.wordIndex === 0
  assert(
    checks,
    'BK.b 拖动后活动行推进且游标不残留',
    dragB.active !== null &&
      dragB.active !== l0 &&
      (dragB.cursor === null || dragB.cursor.lineId !== l0) &&
      derivedB,
    JSON.stringify(dragB),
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
  // 前提：字级游标只在活动行上生效，先把 l1 选为活动行再落游标
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l1)})`)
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
