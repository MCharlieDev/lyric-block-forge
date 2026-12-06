// harness/tests/BI.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B3），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, keyPress, mouse } from '../lib/app.mjs'
import { setView, viewStart } from '../lib/gestures.mjs'

/**
 * BI：字级空格打轴（文本流游标）。
 *
 * 底层只有一套游标逻辑，与缩放 / 卡片形态无关；本组同时覆盖
 * 「未打轴行首字联动行级」「末字换行」「上下键按字跳」「缩小态高亮与按键」。
 */
export default async function testBI(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids

  // 应用内切分出来的字只存在于回放覆盖表：`__lrc.wordTimes` 以 document 行长度为准，
  // 对这类行恒返回空，因此按 replay 键读。
  const replayWordTimes = (lineId) =>
    ev(
      cdp,
      `(function(){
        var st = __lrc.store.getState();
        var id = ${J(lineId)};
        var keys = Object.keys(st.replay.wordTimestamps).filter(function (k) {
          return k.indexOf(id + '#') === 0;
        });
        keys.sort(function (a, b) {
          return Number(a.slice(id.length + 1)) - Number(b.slice(id.length + 1));
        });
        return keys.map(function (k) { return st.replay.wordTimestamps[k]; });
      })()`,
    )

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
  const s5 = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BI.c 首行首字向上 → 无上一可见行，清空选区与游标',
    c5 === null &&
      s5.lineIds.length === 0 &&
      s5.activeLineId === null &&
      s5.anchorLineId === null,
    JSON.stringify({ c5, s5 }),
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

  // ---------- BI.g：点非活动行字卡 → 活动行跟随，空格打该行 ----------
  // 不依赖前面用例的残留值：先清空 l0 时间，再重建 13000 / 14000 两个字级时间
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
  await ev(cdp, '__lrc.store.getState().setPlayhead(13000)')
  await keyPress(cdp, 'Space', ' ', 32)
  await ev(cdp, '__lrc.store.getState().setPlayhead(14000)')
  await keyPress(cdp, 'Space', ' ', 32)
  // 让 l0 变成非活动行（末字打完后活动行已推进到 l1，这里显式再选一次兜底）
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l1)})`)
  const wordsG = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  assert(
    checks,
    'BI.g 造态：l0 两字 13000/14000 且为非活动行',
    wordsG !== null && wordsG[0] === 13000 && wordsG[1] === 14000,
    JSON.stringify(wordsG),
  )
  await setView(cdp, 12800, 2600)
  const chipG = await ev(cdp, `__lrc.chipRect(${J(l0)}, 1)`)
  assert(checks, 'BI.g 命中非活动行字卡', chipG !== null, JSON.stringify(chipG))
  if (chipG !== null) {
    const gx = Math.round(chipG.x)
    const gy = Math.round(chipG.y)
    await mouse(cdp, 'mousePressed', gx, gy, { buttons: 1 })
    await sleep(15)
    await mouse(cdp, 'mouseReleased', gx, gy, { buttons: 0 })
    await sleep(40)
  }
  const cursorG = await ev(cdp, '__lrc.wordCursor()')
  const selG = await ev(cdp, '__lrc.sel()')
  const chipCursorG = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l0)});return b?b.querySelectorAll('[data-word-chip][data-word-cursor]').length:-1})()`,
  )
  const timesL1BeforeG = await ev(cdp, `__lrc.times(${J(l1)})`)
  assert(
    checks,
    'BI.g 点非活动行字卡 → 活动行跟随、游标落该字、蓝光一格',
    cursorG !== null &&
      cursorG.lineId === l0 &&
      cursorG.wordIndex === 1 &&
      selG.activeLineId === l0 &&
      chipCursorG === 1,
    JSON.stringify({ cursorG, selG, chipCursorG }),
  )
  await ev(cdp, '__lrc.store.getState().setPlayhead(16000)')
  await keyPress(cdp, 'Space', ' ', 32)
  const wordsG2 = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const lastG = await ev(cdp, '__lrc.last()')
  const timesL1AfterG = await ev(cdp, `__lrc.times(${J(l1)})`)
  assert(
    checks,
    'BI.g 空格打到被点行（word-timestamp，旧活动行不变）',
    wordsG2 !== null &&
      wordsG2[1] === 16000 &&
      lastG !== null &&
      lastG.kind === 'word-timestamp' &&
      JSON.stringify(timesL1BeforeG) === JSON.stringify(timesL1AfterG),
    JSON.stringify({ wordsG2, kind: lastG && lastG.kind, timesL1BeforeG, timesL1AfterG }),
  )

  // ---------- BI.h：拖非活动行字卡 → 活动行跟随 ----------
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
  await ev(cdp, '__lrc.store.getState().setPlayhead(13000)')
  await keyPress(cdp, 'Space', ' ', 32)
  await ev(cdp, '__lrc.store.getState().setPlayhead(14000)')
  await keyPress(cdp, 'Space', ' ', 32)
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l1)})`)
  const viewH = await setView(cdp, 12800, 2600)
  const ppmsH = viewH.info && viewH.info.pixelsPerMs ? viewH.info.pixelsPerMs : 0
  const chipH = await ev(cdp, `__lrc.chipRect(${J(l0)}, 0)`)
  assert(
    checks,
    'BI.h 命中非活动行首字卡（视口几何可用）',
    chipH !== null && ppmsH > 0,
    JSON.stringify({ chipH, ppmsH }),
  )
  if (chipH !== null && ppmsH > 0) {
    const hx = Math.round(chipH.x)
    const hy = Math.round(chipH.y)
    // 水平拖 +100ms 对应的像素；至少 6px 保证越过 4px 拖动阈值
    const dx = Math.max(6, Math.round(100 * ppmsH))
    await mouse(cdp, 'mousePressed', hx, hy, { buttons: 1 })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', hx + dx, hy, { buttons: 1, button: 'left' })
    await sleep(20)
    await mouse(cdp, 'mouseReleased', hx + dx, hy, { buttons: 0 })
    await sleep(80)
  }
  const wordsH = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const cursorH = await ev(cdp, '__lrc.wordCursor()')
  const selH = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BI.h 拖非活动行字卡 → 字级平移 + 活动行跟随',
    wordsH !== null &&
      Math.abs(wordsH[0] - 13100) <= 1 &&
      cursorH !== null &&
      cursorH.lineId === l0 &&
      cursorH.wordIndex === 0 &&
      selH.activeLineId === l0,
    JSON.stringify({ wordsH, cursorH, selH }),
  )
  await ev(cdp, '__lrc.store.getState().setPlayhead(16000)')
  await keyPress(cdp, 'Space', ' ', 32)
  const wordsH2 = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const lastH = await ev(cdp, '__lrc.last()')
  const wordsH1 = await ev(cdp, `__lrc.wordTimes(${J(l1)})`)
  assert(
    checks,
    'BI.h 空格打到被拖行（word-timestamp）',
    wordsH2 !== null && wordsH2[0] === 16000 && lastH !== null && lastH.kind === 'word-timestamp',
    JSON.stringify({ wordsH2, kind: lastH && lastH.kind }),
  )
  assert(
    checks,
    'BI.h 原活动行 l1 字级时间保持为空',
    Array.isArray(wordsH1) && wordsH1.every((t) => t === null),
    JSON.stringify(wordsH1),
  )

  // ---------- BI.i：应用内切分只写回放 → 单行微调必须带着字卡一起走 ----------
  // 根因回归：stampWordAt / nudgeWordsByOffset / nudgeLine 若拿 document 行的字级数组
  // 当边界，切分出来的字会被整批判越界。这里用无字级的纯文本行现场切分。
  const splitTarget = await ev(
    cdp,
    `(function(){
      var st = __lrc.store.getState();
      var vis = __lrc.visibleIds();
      for (var i = 2; i < vis.length; i++) {
        var l = st.document.lines.find(function (x) { return x.id === vis[i]; });
        if (l && l.wordTimestamps.length === 0 && l.text.length >= 3) {
          return { id: l.id, text: l.text };
        }
      }
      return null;
    })()`,
  )
  assert(checks, 'BI.i 找到纯文本目标行', splitTarget !== null, JSON.stringify(splitTarget))
  if (splitTarget !== null) {
    const lid = splitTarget.id
    const text = splitTarget.text
    const n = text.length
    const cut1 = Math.floor(n / 3)
    const cut2 = Math.floor((2 * n) / 3)
    const segs = [
      { start: 0, end: cut1, text: text.slice(0, cut1) },
      { start: cut1, end: cut2, text: text.slice(cut1, cut2) },
      { start: cut2, end: n, text: text.slice(cut2) },
    ]
    const commit = await ev(
      cdp,
      `__lrc.store.getState().commitWordSegments(${J(lid)}, ${J(segs)}, { placementStartMs: 20000 })`,
    )
    assert(checks, 'BI.i 切分提交成功', commit && commit.ok === true, JSON.stringify(commit))
    const docWords = await ev(
      cdp,
      `(function(){var s=__lrc.store.getState();var l=s.document.lines.find(function(x){return x.id===${J(lid)}});return l.wordTimestamps.length})()`,
    )
    assert(checks, 'BI.i 文档行字级仍为空（切分只写回放）', docWords === 0, `docWords=${docWords}`)
    const lineBefore = await ev(cdp, `__lrc.times(${J(lid)})`)
    const wordsI = await replayWordTimes(lid)
    assert(
      checks,
      'BI.i 回放层三字 + 行级时间已就位',
      wordsI !== null && wordsI.length === 3 && lineBefore.length === 1,
      JSON.stringify({ wordsI, lineBefore }),
    )
    await ev(cdp, `__lrc.store.getState().selectLine(${J(lid)})`)
    await ev(cdp, '__lrc.store.getState().setWordCursor(null)')
    await keyPress(cdp, 'ArrowRight', 'ArrowRight', 39)
    const lineAfter = await ev(cdp, `__lrc.times(${J(lid)})`)
    const wordsAfter = await replayWordTimes(lid)
    const lastI = await ev(cdp, '__lrc.last()')
    assert(
      checks,
      'BI.i 单行 +10ms：行级与三张字卡同步平移',
      Array.isArray(wordsAfter) &&
        wordsAfter.length === 3 &&
        lineAfter[0] === lineBefore[0] + 10 &&
        wordsAfter.every((time, index) => time === wordsI[index] + 10) &&
        lastI !== null &&
        lastI.kind === 'manual-nudge' &&
        lastI.scope.wordRefs.length === 3,
      JSON.stringify({ lineBefore, lineAfter, wordsI, wordsAfter, last: lastI && lastI.kind }),
    )

    // ---------- BI.j：行首拖动越过字卡 → 被推平的字卡跟随新行首 ----------
    const pushedTo = wordsAfter[1] + 5
    await ev(cdp, `__lrc.store.getState().setLineStartWithPush(${J(lid)}, ${pushedTo})`)
    const lineJ = await ev(cdp, `__lrc.times(${J(lid)})`)
    const wordsJ = await replayWordTimes(lid)
    const lastJ = await ev(cdp, '__lrc.last()')
    assert(
      checks,
      'BI.j 行首推到第 2 字之后：前两字被推平、第 3 字不动',
      lineJ[0] === pushedTo &&
        wordsJ[0] === pushedTo &&
        wordsJ[1] === pushedTo &&
        wordsJ[2] === wordsAfter[2] &&
        lastJ !== null &&
        lastJ.kind === 'manual-timestamp',
      JSON.stringify({ pushedTo, lineJ, wordsJ, last: lastJ && lastJ.kind }),
    )
  }

  // ---------- BI.n / BI.o / BI.p：拖拽时间预览三处同源 ----------
  // 读数一律走 DOM 文本（字卡 chip 的 textContent 形如 `13.100你`），不新增探针函数。
  const mini = (ms) => {
    if (ms === null || ms === undefined) return '--'
    const safe = Math.max(0, ms)
    const pad = (value, width) => String(value).padStart(width, '0')
    return `${pad(Math.floor((safe % 60000) / 1000), 2)}.${pad(Math.floor(safe % 1000), 3)}`
  }
  const chipText = (lineId, wordIndex) =>
    ev(
      cdp,
      `(function(){
        var b = __lrc.block(${J(lineId)});
        if (!b) return null;
        var chips = b.querySelectorAll('[data-word-chip][data-chip-time-ms]');
        for (var i = 0; i < chips.length; i++) {
          var raw = chips[i].getAttribute('data-chip-indices') || '';
          var indices = raw === '' ? [] : raw.split(',').map(Number);
          if (indices.indexOf(${wordIndex}) >= 0) return chips[i].textContent;
        }
        return null;
      })()`,
    )
  const chipMini = async (lineId, wordIndex) => {
    const text = await chipText(lineId, wordIndex)
    const matched = typeof text === 'string' ? text.match(/^\d{2}\.\d{3}/) : null
    return matched === null ? null : matched[0]
  }
  const rebuildL0 = async () => {
    await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l0)})`)
    await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
    await ev(cdp, '__lrc.store.getState().setPlayhead(13000)')
    await keyPress(cdp, 'Space', ' ', 32)
    await ev(cdp, '__lrc.store.getState().setPlayhead(14000)')
    await keyPress(cdp, 'Space', ' ', 32)
  }

  // BI.n：拖块体 → 每张字卡的时间文本按同一位移更新；松手后与库一致
  await rebuildL0()
  const viewN = await setView(cdp, 12800, 2600)
  const ppmsN = viewN.info && viewN.info.pixelsPerMs ? viewN.info.pixelsPerMs : 0
  const rectN = await ev(cdp, `__lrc.rect(${J(l0)})`)
  assert(
    checks,
    'BI.n 命中块体与视口几何',
    rectN !== null && ppmsN > 0,
    JSON.stringify({ rectN, ppmsN }),
  )
  let movedN = false
  let midN = null
  let deltaN = 0
  if (rectN !== null && ppmsN > 0) {
    const nx = Math.round(rectN.left + rectN.width / 2)
    // 块体底部避开字卡与行首手柄
    const ny = Math.round(rectN.top + rectN.height - 8)
    deltaN = Math.round(100 * ppmsN)
    const dxN = Math.max(6, deltaN)
    deltaN = Math.round(dxN / ppmsN)
    await mouse(cdp, 'mousePressed', nx, ny, { buttons: 1 })
    await sleep(25)
    await mouse(cdp, 'mouseMoved', nx + dxN, ny, { buttons: 1, button: 'left' })
    await sleep(35)
    midN = { w0: await chipMini(l0, 0), w1: await chipMini(l0, 1) }
    await mouse(cdp, 'mouseReleased', nx + dxN, ny, { buttons: 0 })
    await sleep(100)
    movedN = true
  }
  const wordsN = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const chipN = { w0: await chipMini(l0, 0), w1: await chipMini(l0, 1) }
  assert(
    checks,
    'BI.n 块拖动中字卡时间实时预览（base+位移）',
    movedN &&
      midN !== null &&
      midN.w0 === mini(13000 + deltaN) &&
      midN.w1 === mini(14000 + deltaN),
    JSON.stringify({ midN, deltaN, expect: [mini(13000 + deltaN), mini(14000 + deltaN)] }),
  )
  assert(
    checks,
    'BI.n 块拖动松手后字卡文本与库一致',
    movedN &&
      Array.isArray(wordsN) &&
      chipN.w0 === mini(wordsN[0]) &&
      chipN.w1 === mini(wordsN[1]),
    JSON.stringify({ chipN, wordsN }),
  )

  // BI.o：拖字卡本体 → 该卡文本实时变化；拖动中 Esc → 文本复原且库未变
  await rebuildL0()
  const viewO = await setView(cdp, 12800, 2600)
  const ppmsO = viewO.info && viewO.info.pixelsPerMs ? viewO.info.pixelsPerMs : 0
  const chipO = await ev(cdp, `__lrc.chipRect(${J(l0)}, 0)`)
  assert(
    checks,
    'BI.o 命中字卡',
    chipO !== null && ppmsO > 0,
    JSON.stringify({ chipO, ppmsO }),
  )
  let midO = null
  let afterEscO = null
  let deltaO = 0
  let wordsO = null
  if (chipO !== null && ppmsO > 0) {
    const ox = Math.round(chipO.x)
    const oy = Math.round(chipO.y)
    const dxO = Math.max(6, Math.round(80 * ppmsO))
    deltaO = Math.round(dxO / ppmsO)
    await mouse(cdp, 'mousePressed', ox, oy, { buttons: 1 })
    await sleep(25)
    await mouse(cdp, 'mouseMoved', ox + dxO, oy, { buttons: 1, button: 'left' })
    await sleep(35)
    midO = await chipMini(l0, 0)
    await keyPress(cdp, 'Escape', 'Escape', 27)
    await sleep(60)
    afterEscO = await chipMini(l0, 0)
    await mouse(cdp, 'mouseReleased', ox + dxO, oy, { buttons: 0 })
    await sleep(80)
    wordsO = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  }
  assert(
    checks,
    'BI.o 字卡拖动中文本跟随位移',
    midO !== null && midO === mini(13000 + deltaO),
    JSON.stringify({ midO, deltaO }),
  )
  assert(
    checks,
    'BI.o 拖动中 Esc → 文本复原且库未变',
    afterEscO === mini(13000) &&
      Array.isArray(wordsO) &&
      wordsO[0] === 13000 &&
      wordsO[1] === 14000,
    JSON.stringify({ afterEscO, wordsO }),
  )

  // BI.p：拖行首 → 本行第一张字卡显示新行首时间；松手后与库一致
  await rebuildL0()
  const viewP = await setView(cdp, 12800, 2600)
  const ppmsP = viewP.info && viewP.info.pixelsPerMs ? viewP.info.pixelsPerMs : 0
  const handleP = await ev(
    cdp,
    `(function(){
      var b = __lrc.block(${J(l0)});
      if (!b) return null;
      var h = b.querySelector('[data-line-start-handle]');
      if (!h) return null;
      var r = h.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`,
  )
  let midP = null
  let deltaP = 0
  let wordsP = null
  let chipP = null
  if (handleP !== null && ppmsP > 0) {
    const px = Math.round(handleP.x)
    const py = Math.round(handleP.y)
    const dxP = Math.max(8, Math.round(500 * ppmsP))
    deltaP = Math.round(dxP / ppmsP)
    await mouse(cdp, 'mousePressed', px, py, { buttons: 1 })
    await sleep(25)
    await mouse(cdp, 'mouseMoved', px + dxP, py, { buttons: 1, button: 'left' })
    await sleep(35)
    midP = await chipMini(l0, 0)
    await mouse(cdp, 'mouseReleased', px + dxP, py, { buttons: 0 })
    await sleep(100)
    wordsP = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
    chipP = await chipMini(l0, 0)
  }
  assert(
    checks,
    'BI.p 行首拖动中第一张字卡显示新行首时间',
    midP !== null && midP === mini(13000 + deltaP),
    JSON.stringify({ midP, deltaP }),
  )
  assert(
    checks,
    'BI.p 行首拖动松手后字卡文本与库一致',
    Array.isArray(wordsP) && wordsP[0] === 13000 + deltaP && chipP === mini(wordsP[0]),
    JSON.stringify({ chipP, wordsP, deltaP }),
  )

  // ---------- BI.u / BI.v / BI.w：行级 = min(全部字级) 不变量 ----------
  // 关掉吸附，保证位移与期望值严格按像素换算，不受播放头 / 邻行时间干扰。
  await ev(cdp, '__lrc.updateSettings({ snapEnabled: false })')
  await sleep(40)

  // BI.u：行级 13000、拖第 2 字（14000）到早于行级 → 行级被拉到该字时间
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l0)})`)
  await ev(
    cdp,
    `__lrc.store.getState().setWordTimestamps(${J(l0)}, [
      { wordIndex: 0, timeMs: 13000 },
      { wordIndex: 1, timeMs: 14000 },
    ])`,
  )
  await sleep(40)
  const baseU = await ev(cdp, `({ times: __lrc.times(${J(l0)}), words: __lrc.wordTimes(${J(l0)}) })`)
  const viewU = await setView(cdp, 12500, 2600)
  const ppmsU = viewU.info && viewU.info.pixelsPerMs ? viewU.info.pixelsPerMs : 0
  const chipU = await ev(cdp, `__lrc.chipRect(${J(l0)}, 1)`)
  let deltaU = 0
  let wordsU = null
  let timesU = null
  let lastU = null
  if (chipU !== null && ppmsU > 0) {
    const ux = Math.round(chipU.x)
    const uy = Math.round(chipU.y)
    const dxU = Math.max(8, Math.round(1100 * ppmsU))
    // 向左拖动：Δms 取负，期望值 = 14000 + deltaU
    deltaU = -Math.round(dxU / ppmsU)
    await mouse(cdp, 'mousePressed', ux, uy, { buttons: 1 })
    await sleep(25)
    await mouse(cdp, 'mouseMoved', ux - dxU, uy, { buttons: 1, button: 'left' })
    await sleep(35)
    await mouse(cdp, 'mouseReleased', ux - dxU, uy, { buttons: 0 })
    await sleep(100)
    wordsU = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
    timesU = await ev(cdp, `__lrc.times(${J(l0)})`)
    lastU = await ev(cdp, '__lrc.last()')
  }
  assert(
    checks,
    'BI.u 拖第 2 字到早于行级 → 行级变为该字时间（不再只认首字）',
    baseU.times.length === 1 &&
      baseU.times[0] === 13000 &&
      Array.isArray(wordsU) &&
      wordsU[1] === 14000 + deltaU &&
      timesU.length === 1 &&
      timesU[0] === 14000 + deltaU &&
      timesU[0] < 13000 &&
      lastU !== null &&
      lastU.kind === 'word-timestamp' &&
      lastU.delta.mode === 'absolute',
    JSON.stringify({ baseU, deltaU, wordsU, timesU, last: lastU && lastU.delta }),
  )

  // BI.v：行级为空时先打第 2 个字 → 行级 = 该字时间
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l0)}, 1)`)
  await ev(cdp, '__lrc.store.getState().setPlayhead(15000)')
  await keyPress(cdp, 'Space', ' ', 32)
  const wordsV = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const timesV = await ev(cdp, `__lrc.times(${J(l0)})`)
  const lastV = await ev(cdp, '__lrc.last()')
  assert(
    checks,
    'BI.v 行级为空时先打第 2 字 → 行级 = 该字时间',
    Array.isArray(wordsV) &&
      wordsV[0] === null &&
      wordsV[1] === 15000 &&
      timesV.length === 1 &&
      timesV[0] === 15000 &&
      lastV !== null &&
      lastV.kind === 'word-timestamp' &&
      lastV.delta.mode === 'absolute',
    JSON.stringify({ wordsV, timesV, last: lastV && lastV.delta }),
  )

  // BI.w：行级 10000、拖第 2 字到 10500（仍晚于行级）→ 行级不变，日志走 offset
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l0)})`)
  await ev(
    cdp,
    `__lrc.store.getState().setWordTimestamps(${J(l0)}, [
      { wordIndex: 0, timeMs: 10000 },
      { wordIndex: 1, timeMs: 10400 },
    ])`,
  )
  await sleep(40)
  const viewW = await setView(cdp, 9500, 2600)
  const ppmsW = viewW.info && viewW.info.pixelsPerMs ? viewW.info.pixelsPerMs : 0
  const chipW = await ev(cdp, `__lrc.chipRect(${J(l0)}, 1)`)
  let deltaW = 0
  let wordsW = null
  let timesW = null
  let lastW = null
  if (chipW !== null && ppmsW > 0) {
    const wx = Math.round(chipW.x)
    const wy = Math.round(chipW.y)
    const dxW = Math.max(6, Math.round(100 * ppmsW))
    deltaW = Math.round(dxW / ppmsW)
    await mouse(cdp, 'mousePressed', wx, wy, { buttons: 1 })
    await sleep(25)
    await mouse(cdp, 'mouseMoved', wx + dxW, wy, { buttons: 1, button: 'left' })
    await sleep(35)
    await mouse(cdp, 'mouseReleased', wx + dxW, wy, { buttons: 0 })
    await sleep(100)
    wordsW = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
    timesW = await ev(cdp, `__lrc.times(${J(l0)})`)
    lastW = await ev(cdp, '__lrc.last()')
  }
  assert(
    checks,
    'BI.w 拖第 2 字仍晚于行级 → 行级不变且日志为 offset',
    Array.isArray(wordsW) &&
      wordsW[1] === 10400 + deltaW &&
      timesW.length === 1 &&
      timesW[0] === 10000 &&
      lastW !== null &&
      lastW.kind === 'word-timestamp' &&
      lastW.delta.mode === 'offset' &&
      Array.isArray(lastW.scope.lineIds) &&
      lastW.scope.lineIds.length === 0,
    JSON.stringify({ deltaW, wordsW, timesW, last: lastW && { delta: lastW.delta, scope: lastW.scope } }),
  )

  // ---------- BI.x / BI.y / BI.z / BI.aa / BI.ab：选中位置与边界清空规则 ----------
  const l2 = ids[2]
  const l3 = ids[3]

  // BI.x 阶段一：无选中按 ↓ → 首可见行；该行有字位 → 落首字
  await ev(cdp, '__lrc.store.getState().clearLineSelection()')
  await keyPress(cdp, 'ArrowDown', 'ArrowDown', 40)
  const xSel1 = await ev(cdp, '__lrc.sel()')
  const xCursor1 = await ev(cdp, '__lrc.wordCursor()')
  const visibleX = await ev(cdp, '__lrc.visibleIds()')

  // BI.y：停在最后一行按 ↓ → 选区四字段全空、日志不新增
  const lastX = visibleX[visibleX.length - 1]
  await ev(cdp, `__lrc.store.getState().selectLine(${J(lastX)})`)
  await ev(cdp, '__lrc.store.getState().setWordCursor(null)')
  const logYBefore = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'ArrowDown', 'ArrowDown', 40)
  const ySel = await ev(cdp, '__lrc.sel()')
  const yCursor = await ev(cdp, '__lrc.wordCursor()')
  const logYAfter = await ev(cdp, '__lrc.logLen()')
  assert(
    checks,
    'BI.y 末行按 ↓ → 选区四字段全空且日志不新增',
    ySel.lineIds.length === 0 &&
      ySel.activeLineId === null &&
      ySel.anchorLineId === null &&
      yCursor === null &&
      logYAfter === logYBefore,
    JSON.stringify({ ySel, yCursor, logYBefore, logYAfter }),
  )

  // BI.z：点有字级的行体 → activeLineId = 该行、wordCursor = 首字
  // l2 是 BI.i 在回放层切成三段的行：先把游标点到第 3 字，再点行体验证不残留
  const wordsZ = await replayWordTimes(l2)
  const zFirst = wordsZ[0] ?? 0
  const zLast = wordsZ[wordsZ.length - 1] ?? zFirst
  await setView(cdp, Math.max(0, zFirst - 400), Math.max(1200, zLast - zFirst + 800))
  const chipZ = await ev(cdp, `__lrc.chipRect(${J(l2)}, 2)`)
  if (chipZ !== null) {
    const zx = Math.round(chipZ.x)
    const zy = Math.round(chipZ.y)
    await mouse(cdp, 'mousePressed', zx, zy, { buttons: 1 })
    await sleep(15)
    await mouse(cdp, 'mouseReleased', zx, zy, { buttons: 0 })
    await sleep(40)
  }
  const zCursorChip = await ev(cdp, '__lrc.wordCursor()')
  const rectZ = await ev(cdp, `__lrc.rect(${J(l2)})`)
  if (rectZ !== null) {
    // word 模式的字卡从 top-1 铺到 bottom-0，整块下部都是字卡；
    // 只有顶部 4px 拖动横条是行体空白（命中它不是字卡，按行体点选处理）。
    const bx = Math.round(rectZ.left + Math.max(24, Math.min(rectZ.width / 2, 200)))
    const by = Math.round(rectZ.top + 2)
    await mouse(cdp, 'mousePressed', bx, by, { buttons: 1 })
    await sleep(15)
    await mouse(cdp, 'mouseReleased', bx, by, { buttons: 0 })
    await sleep(80)
  }
  const zSelBody = await ev(cdp, '__lrc.sel()')
  const zCursorBody = await ev(cdp, '__lrc.wordCursor()')
  assert(
    checks,
    'BI.z 点有字级行体 → 活动行 = 该行、游标回到首字（不残留第 3 字）',
    chipZ !== null &&
      zCursorChip !== null && zCursorChip.lineId === l2 && zCursorChip.wordIndex === 2 &&
      rectZ !== null &&
      zSelBody.activeLineId === l2 &&
      zCursorBody !== null && zCursorBody.lineId === l2 && zCursorBody.wordIndex === 0,
    JSON.stringify({ chipZ, zCursorChip, rectZ, zSelBody, zCursorBody }),
  )

  // BI.ab：非末行末字按空格 → 换行：活动行 = 下一可见行，游标按下一行有无字位派生
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l0)}, 1)`)
  await ev(cdp, '__lrc.store.getState().setPlayhead(28000)')
  const logABBefore = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'Space', ' ', 32)
  const wordsAB = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const logABAfter = await ev(cdp, '__lrc.logLen()')
  const selAB = await ev(cdp, '__lrc.sel()')
  const cursorAB = await ev(cdp, '__lrc.wordCursor()')
  const visibleAB = await ev(cdp, '__lrc.visibleIds()')
  assert(
    checks,
    'BI.ab 非末行末字按空格 → 换行到下一可见行、游标按该行有无字位派生',
    Array.isArray(wordsAB) &&
      wordsAB[1] === 28000 &&
      logABAfter === logABBefore + 1 &&
      selAB.activeLineId === visibleAB[1] &&
      cursorAB === null,
    JSON.stringify({ wordsAB, logABBefore, logABAfter, selAB, cursorAB, visibleAB }),
  )

  // BI.aa：末行末字按空格 → 落盘后四字段全空；再按一次空格无变化
  const l3Text = (await ev(cdp, '__lrc.texts()'))[3]
  const n3 = l3Text.length
  const cutA1 = Math.floor(n3 / 3)
  const cutA2 = Math.floor((2 * n3) / 3)
  const segsAA = [
    { start: 0, end: cutA1, text: l3Text.slice(0, cutA1) },
    { start: cutA1, end: cutA2, text: l3Text.slice(cutA1, cutA2) },
    { start: cutA2, end: n3, text: l3Text.slice(cutA2) },
  ]
  await ev(cdp, `__lrc.store.getState().commitWordSegments(${J(l3)}, ${J(segsAA)})`)
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l3)})`)
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l3)}, 2)`)
  await ev(cdp, '__lrc.store.getState().setPlayhead(31000)')
  const logAABefore = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'Space', ' ', 32)
  const wordsAA = await replayWordTimes(l3)
  const logAAAfter = await ev(cdp, '__lrc.logLen()')
  const selAA = await ev(cdp, '__lrc.sel()')
  const cursorAA = await ev(cdp, '__lrc.wordCursor()')
  const docAA = await ev(cdp, 'JSON.stringify(__lrc.store.getState().document)')
  await keyPress(cdp, 'Space', ' ', 32)
  const logAA2 = await ev(cdp, '__lrc.logLen()')
  const docAA2 = await ev(cdp, 'JSON.stringify(__lrc.store.getState().document)')
  assert(
    checks,
    'BI.aa 末行末字按空格 → 落盘且四字段全空；再按空格无变化',
    Array.isArray(wordsAA) &&
      wordsAA[2] === 31000 &&
      logAAAfter === logAABefore + 1 &&
      selAA.lineIds.length === 0 &&
      selAA.activeLineId === null &&
      selAA.anchorLineId === null &&
      cursorAA === null &&
      logAA2 === logAAAfter &&
      docAA2 === docAA,
    JSON.stringify({
      wordsAA,
      logAABefore,
      logAAAfter,
      selAA,
      cursorAA,
      logAA2,
      docSame: docAA2 === docAA,
    }),
  )

  // ---------- BI.ac ~ BI.af：同一行内多选字卡与整组平移 ----------
  // 把 l0 重切成 4 个字级（间隔 600ms），让点选与拖动都落在一屏内
  const l0TextAC = (await ev(cdp, '__lrc.texts()'))[0]
  const nAC = l0TextAC.length
  const ac1 = Math.max(1, Math.floor(nAC / 4))
  const ac2 = Math.max(ac1 + 1, Math.floor(nAC / 2))
  const ac3 = Math.max(ac2 + 1, Math.floor((3 * nAC) / 4))
  const segsAC = [
    { start: 0, end: ac1, text: l0TextAC.slice(0, ac1) },
    { start: ac1, end: ac2, text: l0TextAC.slice(ac1, ac2) },
    { start: ac2, end: ac3, text: l0TextAC.slice(ac2, ac3) },
    { start: ac3, end: nAC, text: l0TextAC.slice(ac3) },
  ]
  const fourTimes = [10000, 10600, 11200, 11800]
  const resetFourChips = async () => {
    await ev(
      cdp,
      `__lrc.store.getState().commitWordSegments(${J(l0)}, ${J(segsAC)}, { times: ${J(fourTimes)} })`,
    )
    await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
    await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l0)}, 0)`)
    await sleep(70)
  }
  /** 点一下字卡并带上修饰键（Ctrl=2 / Shift=8）。 */
  const clickChip = async (rect, modifiers) => {
    const cx = Math.round(rect.x)
    const cy = Math.round(rect.y)
    await mouse(cdp, 'mousePressed', cx, cy, { buttons: 1, modifiers })
    await sleep(15)
    await mouse(cdp, 'mouseReleased', cx, cy, { buttons: 0, modifiers })
    await sleep(50)
  }
  /** l0 内 selected / active 字卡的 DOM 数量。 */
  const chipFlags = () =>
    ev(
      cdp,
      `(function(){var b=__lrc.block(${J(l0)});if(!b)return null;return {selected:b.querySelectorAll('[data-word-chip][data-chip-selected]').length,active:b.querySelectorAll('[data-word-chip][data-chip-active]').length}})()`,
    )

  await resetFourChips()
  const viewAC = await setView(cdp, 9700, 2600)
  const ppmsAC = viewAC.info && viewAC.info.pixelsPerMs ? viewAC.info.pixelsPerMs : 0
  // 先清空字级集合（行仍选中），再 Ctrl 连点两张卡
  await ev(cdp, '__lrc.store.getState().setWordCursor(null)')
  const acChip0 = await ev(cdp, `__lrc.chipRect(${J(l0)}, 0)`)
  const acChip1 = await ev(cdp, `__lrc.chipRect(${J(l0)}, 1)`)
  if (acChip0 !== null && acChip1 !== null && ppmsAC > 0) {
    await clickChip(acChip0, 2)
    await clickChip(acChip1, 2)
  }
  const acIndices = await ev(cdp, '__lrc.store.getState().selection.wordIndices.slice()')
  const acCursor = await ev(cdp, '__lrc.wordCursor()')
  const acFlags = await chipFlags()
  const acWordsBefore = await replayWordTimes(l0)
  const acLogBefore = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.store.getState().setPlayhead(12000)')
  await keyPress(cdp, 'Space', ' ', 32)
  const acWordsAfter = await replayWordTimes(l0)
  const acLogAfter = await ev(cdp, '__lrc.logLen()')
  assert(
    checks,
    'BI.ac Ctrl 点两字 → 两卡 selected / 游标卡 active；空格只打游标字',
    Array.isArray(acIndices) &&
      acIndices.length === 2 &&
      acIndices[0] === 0 &&
      acIndices[1] === 1 &&
      acCursor !== null &&
      acCursor.lineId === l0 &&
      acCursor.wordIndex === 0 &&
      acFlags !== null &&
      acFlags.selected === 2 &&
      acFlags.active === 1 &&
      Array.isArray(acWordsBefore) &&
      Array.isArray(acWordsAfter) &&
      acWordsAfter[0] === 12000 &&
      acWordsAfter[1] === acWordsBefore[1] &&
      acLogAfter === acLogBefore + 1,
    JSON.stringify({ acIndices, acCursor, acFlags, acWordsBefore, acWordsAfter, acLogBefore, acLogAfter, ppmsAC }),
  )

  // BI.ad：多选组 [0,1] 内拖其中一张 → 两字同 delta、间隔不变、日志 1 条 offset
  await resetFourChips()
  const adChip1 = await ev(cdp, `__lrc.chipRect(${J(l0)}, 1)`)
  if (adChip1 !== null) await clickChip(adChip1, 2)
  const adIndices = await ev(cdp, '__lrc.store.getState().selection.wordIndices.slice()')
  const adWordsBefore = await replayWordTimes(l0)
  const adTimesBefore = await ev(cdp, `__lrc.times(${J(l0)})`)
  const adLogBefore = await ev(cdp, '__lrc.logLen()')
  let deltaAD = 0
  if (adChip1 !== null && ppmsAC > 0) {
    const ax = Math.round(adChip1.x)
    const ay = Math.round(adChip1.y)
    const dxAD = Math.max(6, Math.round(100 * ppmsAC))
    deltaAD = Math.round(dxAD / ppmsAC)
    await mouse(cdp, 'mousePressed', ax, ay, { buttons: 1 })
    await sleep(25)
    await mouse(cdp, 'mouseMoved', ax + dxAD, ay, { buttons: 1, button: 'left' })
    await sleep(35)
    await mouse(cdp, 'mouseReleased', ax + dxAD, ay, { buttons: 0 })
    await sleep(100)
  }
  const adWordsAfter = await replayWordTimes(l0)
  const adTimesAfter = await ev(cdp, `__lrc.times(${J(l0)})`)
  const adLast = await ev(cdp, '__lrc.last()')
  assert(
    checks,
    'BI.ad 拖多选组内一张 → 两字同 delta、间隔不变、日志 1 条 offset',
    Array.isArray(adIndices) &&
      adIndices.length === 2 &&
      adIndices[0] === 0 &&
      adIndices[1] === 1 &&
      Array.isArray(adWordsBefore) &&
      Array.isArray(adWordsAfter) &&
      adWordsAfter[0] === adWordsBefore[0] + deltaAD &&
      adWordsAfter[1] === adWordsBefore[1] + deltaAD &&
      adWordsAfter[1] - adWordsAfter[0] === adWordsBefore[1] - adWordsBefore[0] &&
      adWordsAfter[2] === adWordsBefore[2] &&
      adWordsAfter[3] === adWordsBefore[3] &&
      Array.isArray(adTimesAfter) &&
      adTimesAfter.length === 1 &&
      adTimesAfter[0] === adTimesBefore[0] &&
      adLast !== null &&
      adLast.kind === 'word-timestamp' &&
      adLast.delta.mode === 'offset' &&
      Array.isArray(adLast.scope.lineIds) &&
      adLast.scope.lineIds.length === 0 &&
      Array.isArray(adLast.scope.wordRefs) &&
      adLast.scope.wordRefs.length === 2,
    JSON.stringify({ adIndices, adWordsBefore, adWordsAfter, adTimesBefore, adTimesAfter, deltaAD, last: adLast && { delta: adLast.delta, scope: adLast.scope } }),
  )

  // BI.ae：Shift 点第 4 字 → 从游标到目标闭区间全部选中
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(l0)}, 0)`)
  const aeChip3 = await ev(cdp, `__lrc.chipRect(${J(l0)}, 3)`)
  if (aeChip3 !== null) await clickChip(aeChip3, 8)
  const aeIndices = await ev(cdp, '__lrc.store.getState().selection.wordIndices.slice()')
  const aeCursor = await ev(cdp, '__lrc.wordCursor()')
  const aeFlags = await chipFlags()
  assert(
    checks,
    'BI.ae Shift 点第 4 字 → 首字到第 4 字闭区间全部 selected',
    Array.isArray(aeIndices) &&
      aeIndices.length === 4 &&
      aeIndices[0] === 0 &&
      aeIndices[1] === 1 &&
      aeIndices[2] === 2 &&
      aeIndices[3] === 3 &&
      aeCursor !== null &&
      aeCursor.lineId === l0 &&
      aeCursor.wordIndex === 0 &&
      aeFlags !== null &&
      aeFlags.selected === 4 &&
      aeFlags.active === 1,
    JSON.stringify({ aeIndices, aeCursor, aeFlags }),
  )

  // BI.af：拖整组越过行级 → 行级拉到新 min、日志 1 条 absolute 含全部被拖字+行级；一次 Ctrl+Z 全退
  const afWordsBefore = await replayWordTimes(l0)
  const afTimesBefore = await ev(cdp, `__lrc.times(${J(l0)})`)
  const afLogBefore = await ev(cdp, '__lrc.logLen()')
  const afChip0 = await ev(cdp, `__lrc.chipRect(${J(l0)}, 0)`)
  let deltaAF = 0
  if (afChip0 !== null && ppmsAC > 0) {
    const fx = Math.round(afChip0.x)
    const fy = Math.round(afChip0.y)
    const dxAF = Math.max(6, Math.round(300 * ppmsAC))
    deltaAF = Math.round(-dxAF / ppmsAC)
    await mouse(cdp, 'mousePressed', fx, fy, { buttons: 1 })
    await sleep(25)
    await mouse(cdp, 'mouseMoved', fx - dxAF, fy, { buttons: 1, button: 'left' })
    await sleep(35)
    await mouse(cdp, 'mouseReleased', fx - dxAF, fy, { buttons: 0 })
    await sleep(100)
  }
  const afWordsAfter = await replayWordTimes(l0)
  const afTimesAfter = await ev(cdp, `__lrc.times(${J(l0)})`)
  const afLogAfter = await ev(cdp, '__lrc.logLen()')
  const afLast = await ev(cdp, '__lrc.last()')
  const afValues = afLast !== null && afLast.delta && Array.isArray(afLast.delta.values) ? afLast.delta.values : []
  const afLineValue = afValues.find((value) => value.lineId === l0 && value.wordIndex === null) ?? null
  const afAllWordsWritten = [0, 1, 2, 3].every((index) => {
    const value = afValues.find((item) => item.lineId === l0 && item.wordIndex === index)
    return value !== undefined && Array.isArray(afWordsAfter) && value.timeMs === afWordsAfter[index]
  })
  await keyPress(cdp, 'KeyZ', 'z', 90, 2)
  await sleep(120)
  const afWordsUndo = await replayWordTimes(l0)
  const afTimesUndo = await ev(cdp, `__lrc.times(${J(l0)})`)
  assert(
    checks,
    'BI.af 拖组越过行级 → 行级拉到新 min 且日志 1 条 absolute；一次 Ctrl+Z 全退',
    Array.isArray(afWordsAfter) &&
      Array.isArray(afWordsBefore) &&
      deltaAF < 0 &&
      afWordsAfter.every((time, index) => time === afWordsBefore[index] + deltaAF) &&
      Array.isArray(afTimesAfter) &&
      afTimesAfter.length === 1 &&
      afTimesAfter[0] === afWordsAfter[0] &&
      afTimesAfter[0] < afTimesBefore[0] &&
      afLogAfter === afLogBefore + 1 &&
      afLast !== null &&
      afLast.kind === 'word-timestamp' &&
      afLast.delta.mode === 'absolute' &&
      afValues.length === 5 &&
      afLineValue !== null &&
      afLineValue.timeMs === afWordsAfter[0] &&
      afAllWordsWritten &&
      Array.isArray(afWordsUndo) &&
      JSON.stringify(afWordsUndo) === JSON.stringify(afWordsBefore) &&
      Array.isArray(afTimesUndo) &&
      JSON.stringify(afTimesUndo) === JSON.stringify(afTimesBefore),
    JSON.stringify({
      deltaAF,
      afWordsBefore,
      afWordsAfter,
      afTimesBefore,
      afTimesAfter,
      afLogBefore,
      afLogAfter,
      afValues,
      afWordsUndo,
      afTimesUndo,
    }),
  )

  // ---------- BI.ak：阶梯组整体越界 —— 行头随整组拉到新 min，一次撤销全回 ----------
  // w0 = w1 = 12000（同时间阶梯组），w2 = 15000；把 [0,1] 整组向左拖 600ms
  const l0TextAK = (await ev(cdp, '__lrc.texts()'))[0]
  const nAK = l0TextAK.length
  const ak1 = Math.max(1, Math.floor(nAK / 3))
  const ak2 = Math.max(ak1 + 1, Math.floor((2 * nAK) / 3))
  const segsAK = [
    { start: 0, end: ak1, text: l0TextAK.slice(0, ak1) },
    { start: ak1, end: ak2, text: l0TextAK.slice(ak1, ak2) },
    { start: ak2, end: nAK, text: l0TextAK.slice(ak2) },
  ]
  await ev(
    cdp,
    `__lrc.store.getState().commitWordSegments(${J(l0)}, ${J(segsAK)}, { times: ${J([12000, 12000, 15000])} })`,
  )
  // 切分只写回放字级，行级仍是旧值；显式把行级对齐到组首，才能验证「整组越界拉行头」
  await ev(cdp, `__lrc.store.getState().stampLine(${J(l0)}, 12000)`)
  await ev(cdp, `__lrc.store.getState().selectLine(${J(l0)})`)
  await ev(cdp, `__lrc.store.getState().setWordCursor(null)`)
  const viewAK = await setView(cdp, 9700, 2600)
  const ppmsAK = viewAK.info && viewAK.info.pixelsPerMs ? viewAK.info.pixelsPerMs : 0
  const akChip0 = await ev(cdp, `__lrc.chipRect(${J(l0)}, 0)`)
  const akChip1 = await ev(cdp, `__lrc.chipRect(${J(l0)}, 1)`)
  let deltaAK = 0
  if (akChip0 !== null && akChip1 !== null && ppmsAK > 0) {
    // 同位阶梯组：chip1 更宽、被 chip0 压住，Ctrl 点它的右缘才能命中第二张
    await clickChip(akChip0, 2)
    await clickChip({ x: akChip1.left + akChip1.width - 3, y: akChip1.y }, 2)
    const dxAK = Math.max(6, Math.round(600 * ppmsAK))
    deltaAK = Math.round(-dxAK / ppmsAK)
    const kx = Math.round(akChip0.x)
    const ky = Math.round(akChip0.y)
    await mouse(cdp, 'mousePressed', kx, ky, { buttons: 1 })
    await sleep(25)
    await mouse(cdp, 'mouseMoved', kx - dxAK, ky, { buttons: 1, button: 'left' })
    await sleep(35)
    await mouse(cdp, 'mouseReleased', kx - dxAK, ky, { buttons: 0 })
    await sleep(100)
  }
  const akWordsAfter = await replayWordTimes(l0)
  const akTimesAfter = await ev(cdp, `__lrc.times(${J(l0)})`)
  const akLast = await ev(cdp, '__lrc.last()')
  const akValues = akLast !== null && akLast.delta && Array.isArray(akLast.delta.values) ? akLast.delta.values : []
  const akLineValue = akValues.find((value) => value.lineId === l0 && value.wordIndex === null) ?? null
  await keyPress(cdp, 'KeyZ', 'z', 90, 2)
  await sleep(120)
  const akWordsUndo = await replayWordTimes(l0)
  const akTimesUndo = await ev(cdp, `__lrc.times(${J(l0)})`)
  assert(
    checks,
    'BI.ak 阶梯组整体左移 → w0/w1 同步、w2 不动、行头拉到新 min；一次 Ctrl+Z 全回',
    Array.isArray(akWordsAfter) &&
      deltaAK < 0 &&
      akWordsAfter.length === 3 &&
      akWordsAfter[0] === 12000 + deltaAK &&
      akWordsAfter[1] === 12000 + deltaAK &&
      akWordsAfter[2] === 15000 &&
      Array.isArray(akTimesAfter) &&
      akTimesAfter.length === 1 &&
      akTimesAfter[0] === akWordsAfter[0] &&
      akLast !== null &&
      akLast.kind === 'word-timestamp' &&
      akLast.delta.mode === 'absolute' &&
      akValues.length === 3 &&
      akLineValue !== null &&
      akLineValue.timeMs === akWordsAfter[0] &&
      JSON.stringify(akWordsUndo) === JSON.stringify([12000, 12000, 15000]) &&
      JSON.stringify(akTimesUndo) === JSON.stringify([12000]),
    JSON.stringify({ deltaAK, akWordsAfter, akTimesAfter, akValues, akWordsUndo, akTimesUndo }),
  )

  // ---------- BI.ag：点虚拟块 → 行级选中 + 游标落首字 + 播放头落虚拟起点，不写 document ----------
  // l3 切成 2 字级后清空时间 → 成为未打轴块（虚拟起点 = 最大已打轴起点 + DEFAULT_BLOCK_MS）
  const l1TextAG = (await ev(cdp, '__lrc.texts()'))[3]
  const nAG = l1TextAG.length
  const ag1 = Math.max(1, Math.floor(nAG / 2))
  const segsAG = [
    { start: 0, end: ag1, text: l1TextAG.slice(0, ag1) },
    { start: ag1, end: nAG, text: l1TextAG.slice(ag1) },
  ]
  await ev(
    cdp,
    `__lrc.store.getState().commitWordSegments(${J(l3)}, ${J(segsAG)}, { times: ${J([17000, 17600])} })`,
  )
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l3)})`)
  await sleep(80)
  /** 当前未打轴块的虚拟起点（DEFAULT_BLOCK_MS = 2500）。 */
  const virtualStartOf = async (lineId) => {
    const all = await ev(cdp, '__lrc.ids()')
    let base = 0
    let hasTimed = false
    for (const id of all) {
      const times = await ev(cdp, `__lrc.times(${J(id)})`)
      if (times.length > 0) {
        hasTimed = true
        if (times[0] > base) base = times[0]
      }
    }
    void lineId
    return base + (hasTimed ? 1 : 0) * 2500
  }
  const agVirtual = await virtualStartOf(l3)
  const viewAG = await setView(cdp, Math.max(0, agVirtual - 200), 2600)
  const ppmsAG = viewAG.info && viewAG.info.pixelsPerMs ? viewAG.info.pixelsPerMs : 0
  const agLogBefore = await ev(cdp, '__lrc.logLen()')
  const agVersionBefore = await ev(cdp, '__lrc.store.getState().document.version')
  const agBlock = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l3)});if(!b)return null;var r=b.getBoundingClientRect();return {x:Math.round(r.left+2),y:Math.round(r.top+2),virtualChips:b.querySelectorAll('[data-word-chip][data-chip-virtual="true"]').length}})()`,
  )
  if (agBlock !== null) {
    await mouse(cdp, 'mousePressed', agBlock.x, agBlock.y, { buttons: 1 })
    await sleep(15)
    await mouse(cdp, 'mouseReleased', agBlock.x, agBlock.y, { buttons: 0 })
    await sleep(80)
  }
  const agSel = await ev(cdp, '__lrc.sel()')
  const agCursor = await ev(cdp, '__lrc.wordCursor()')
  const agPlayhead = await ev(cdp, '__lrc.store.getState().playback.playheadMs')
  const agLogAfter = await ev(cdp, '__lrc.logLen()')
  const agVersionAfter = await ev(cdp, '__lrc.store.getState().document.version')
  const agTimes = await ev(cdp, `__lrc.times(${J(l3)})`)
  assert(
    checks,
    'BI.ag 点虚拟块 → 选中该行 + 游标落首字 + 播放头落虚拟起点，且不写 document / 不新增日志',
    agBlock !== null &&
      agBlock.virtualChips === 2 &&
      agSel.activeLineId === l3 &&
      agSel.lineIds.includes(l3) &&
      agCursor !== null &&
      agCursor.lineId === l3 &&
      agCursor.wordIndex === 0 &&
      agPlayhead === agVirtual &&
      Array.isArray(agTimes) &&
      agTimes.length === 0 &&
      agLogAfter === agLogBefore &&
      agVersionAfter === agVersionBefore,
    JSON.stringify({ agVirtual, ppmsAG, agBlock, agSel, agCursor, agPlayhead, agTimes, agLogBefore, agLogAfter }),
  )

  // ---------- BI.ah：虚拟卡与真实卡同一套选中态；点空白整组回落 ----------
  const readChipState = (lineId) =>
    ev(
      cdp,
      `(function(){var b=__lrc.block(${J(lineId)});if(!b)return null;var cs=b.querySelectorAll('[data-word-chip]');var c=cs[0];return c?{selected:c.hasAttribute('data-chip-selected'),cls:c.className,virtual:c.getAttribute('data-chip-virtual'),blockSelected:b.getAttribute('data-selected')}:null})()`,
    )
  const ahBlockSelected = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l3)});return b?b.getAttribute('data-selected'):null})()`,
  )
  // 点首字虚拟卡：走虚拟卡分支也要写 wordIndices，选中标记与真实卡一致
  const ahChip0 = await ev(cdp, `__lrc.chipRect(${J(l3)}, 0)`)
  if (ahChip0 !== null) await clickChip(ahChip0, 0)
  const ahVirtualChip = await readChipState(l3)
  // 真实卡：l0 重切回 4 个不同时间的字，点首字卡取同类选中样式
  await resetFourChips()
  await setView(cdp, 9700, 2600)
  const ahRealChipRect = await ev(cdp, `__lrc.chipRect(${J(l0)}, 0)`)
  if (ahRealChipRect !== null) await clickChip(ahRealChipRect, 0)
  const ahRealChip = await readChipState(l0)
  // 回到虚拟块视图，先点块体选中，再点另一行的空白 → 整组回落
  await setView(cdp, Math.max(0, agVirtual - 200), 2600)
  const ahBlockBack = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l3)});if(!b)return null;var r=b.getBoundingClientRect();return {x:Math.round(r.left+2),y:Math.round(r.top+2)}})()`,
  )
  if (ahBlockBack !== null) {
    await mouse(cdp, 'mousePressed', ahBlockBack.x, ahBlockBack.y, { buttons: 1 })
    await sleep(15)
    await mouse(cdp, 'mouseReleased', ahBlockBack.x, ahBlockBack.y, { buttons: 0 })
    await sleep(80)
  }
  const ahBlank = await ev(
    cdp,
    `(function(){var t=document.querySelector('[data-lyric-track]');if(!t)return null;var tr=t.getBoundingClientRect();var ys=[tr.top+2,tr.bottom-2,tr.top+tr.height/2+1];for(var yi=0;yi<ys.length;yi++){for(var x=Math.round(tr.right-12);x>tr.left+12;x-=40){var el=document.elementFromPoint(x,ys[yi]);if(!el)continue;if(el.closest&&el.closest('[data-lyric-block]'))continue;if(!t.contains(el))continue;return {x:x,y:Math.round(ys[yi])}}}return null})()`,
  )
  if (ahBlank !== null) {
    await mouse(cdp, 'mousePressed', ahBlank.x, ahBlank.y, { buttons: 1 })
    await sleep(15)
    await mouse(cdp, 'mouseReleased', ahBlank.x, ahBlank.y, { buttons: 0 })
    await sleep(80)
  }
  const ahAfterBlank = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l3)});if(!b)return null;return {selected:b.getAttribute('data-selected'),chipSelected:b.querySelectorAll('[data-word-chip][data-chip-selected]').length}})()`,
  )
  const ahCursorAfterBlank = await ev(cdp, '__lrc.wordCursor()')
  assert(
    checks,
    'BI.ah 虚拟块 data-selected=true；虚拟首字卡与真实卡同 class 且带选中标记；点空白全部回落',
    ahBlockSelected === 'true' &&
      ahVirtualChip !== null &&
      ahVirtualChip.virtual === 'true' &&
      ahVirtualChip.selected === true &&
      ahRealChip !== null &&
      ahRealChip.virtual === 'false' &&
      ahRealChip.selected === true &&
      ahVirtualChip.cls === ahRealChip.cls &&
      ahAfterBlank !== null &&
      ahAfterBlank.selected === 'false' &&
      ahAfterBlank.chipSelected === 0 &&
      ahCursorAfterBlank === null,
    JSON.stringify({ ahBlockSelected, ahVirtualChip, ahRealChip, ahBlank, ahAfterBlank, ahCursorAfterBlank }),
  )

  // ---------- BI.ah2：拖虚拟块右移约 200ms → 行级 + null 字级一起落成真实时间 ----------
  const ah2LogBefore = await ev(cdp, '__lrc.logLen()')
  const ah2Block = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l3)});if(!b)return null;var r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+2)}})()`,
  )
  let deltaAH2 = 0
  if (ah2Block !== null && ppmsAG > 0) {
    const dxAH2 = Math.max(6, Math.round(200 * ppmsAG))
    deltaAH2 = Math.round(dxAH2 / ppmsAG)
    await mouse(cdp, 'mousePressed', ah2Block.x, ah2Block.y, { buttons: 1 })
    await sleep(25)
    await mouse(cdp, 'mouseMoved', ah2Block.x + dxAH2, ah2Block.y, { buttons: 1, button: 'left' })
    await sleep(35)
    await mouse(cdp, 'mouseReleased', ah2Block.x + dxAH2, ah2Block.y, { buttons: 0 })
    await sleep(120)
  }
  const ah2Times = await ev(cdp, `__lrc.times(${J(l3)})`)
  const ah2Words = await replayWordTimes(l3)
  const ah2Last = await ev(cdp, '__lrc.last()')
  const ah2Values = ah2Last !== null && ah2Last.delta && Array.isArray(ah2Last.delta.values) ? ah2Last.delta.values : []
  const ah2LogAfter = await ev(cdp, '__lrc.logLen()')
  const ah2Landed = agVirtual + deltaAH2
  await keyPress(cdp, 'KeyZ', 'z', 90, 2)
  await sleep(120)
  const ah2TimesUndo = await ev(cdp, `__lrc.times(${J(l3)})`)
  const ah2WordsUndo = await replayWordTimes(l3)
  // 撤销会改变内容时长，视口因此触发既有的「换音频重新铺满」自动 fit（与本轮无关）；
  // 这里先恢复到虚拟块视图，再验证撤销后的虚拟卡数量，避免把自动 fit 误判成虚拟卡丢失。
  await setView(cdp, Math.max(0, agVirtual - 200), 2600)
  const ah2VirtualChipsUndo = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l3)});return b?b.querySelectorAll('[data-word-chip][data-chip-virtual="true"]').length:-1})()`,
  )
  assert(
    checks,
    'BI.ah2 拖虚拟块 +200ms → 行级与 null 字级按 200 步长落值、一条 absolute；撤销后全回虚拟卡',
    deltaAH2 >= 195 &&
      deltaAH2 <= 205 &&
      ah2Times.length === 1 &&
      Math.abs(ah2Times[0] - ah2Landed) <= 3 &&
      ah2Words.length === 2 &&
      ah2Words[0] === ah2Times[0] &&
      ah2Words[1] === ah2Times[0] + 200 &&
      ah2LogAfter === ah2LogBefore + 1 &&
      ah2Last !== null &&
      ah2Last.kind === 'manual-timestamp' &&
      ah2Last.delta.mode === 'absolute' &&
      ah2Values.length === 3 &&
      typeof ah2Last.description === 'string' &&
      ah2Last.description.indexOf('落定') >= 0 &&
      ah2TimesUndo.length === 0 &&
      ah2WordsUndo.length === 0 &&
      ah2VirtualChipsUndo === 2,
    JSON.stringify({ agVirtual, deltaAH2, ah2Landed, ah2Times, ah2Words, ah2Values, ah2TimesUndo, ah2WordsUndo, ah2VirtualChipsUndo, ah2LogBefore, ah2LogAfter, ah2Last }),
  )

  // ---------- BI.ai：位移 2px 的「拖」等价点击 —— 不落盘、不新增日志，只 seek ----------
  const aiLogBefore = await ev(cdp, '__lrc.logLen()')
  const aiBlock = await ev(
    cdp,
    `(function(){var b=__lrc.block(${J(l3)});if(!b)return null;var r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+2)}})()`,
  )
  if (aiBlock !== null) {
    await mouse(cdp, 'mousePressed', aiBlock.x, aiBlock.y, { buttons: 1 })
    await sleep(20)
    await mouse(cdp, 'mouseMoved', aiBlock.x + 2, aiBlock.y, { buttons: 1, button: 'left' })
    await sleep(30)
    await mouse(cdp, 'mouseReleased', aiBlock.x + 2, aiBlock.y, { buttons: 0 })
    await sleep(100)
  }
  const aiTimes = await ev(cdp, `__lrc.times(${J(l3)})`)
  const aiLogAfter = await ev(cdp, '__lrc.logLen()')
  const aiPlayhead = await ev(cdp, '__lrc.store.getState().playback.playheadMs')
  assert(
    checks,
    'BI.ai 位移 2px 视为点击 → 不落盘、不新增日志，播放头落虚拟起点',
    aiBlock !== null &&
      Array.isArray(aiTimes) &&
      aiTimes.length === 0 &&
      aiLogAfter === aiLogBefore &&
      aiPlayhead === agVirtual,
    JSON.stringify({ aiBlock, aiTimes, aiLogBefore, aiLogAfter, aiPlayhead, agVirtual }),
  )

  // ---------- BI.aj：拖真实块到视口右缘 30px 内自动滚；指针退回 100px 后停住 ----------
  await setView(cdp, 9700, 2600)
  const ajGeom = await ev(
    cdp,
    `(function(){var t=document.querySelector('[data-lyric-track]');var b=__lrc.block(${J(l0)});if(!t||!b)return null;var tr=t.getBoundingClientRect();var br=b.getBoundingClientRect();return {x:Math.round(br.left+Math.min(40,br.width/2)),y:Math.round(br.top+2),trackRight:Math.round(tr.right)}})()`,
  )
  const ajStart0 = await viewStart(cdp)
  if (ajGeom !== null) {
    await mouse(cdp, 'mousePressed', ajGeom.x, ajGeom.y, { buttons: 1 })
    await sleep(30)
    await mouse(cdp, 'mouseMoved', ajGeom.trackRight - 30, ajGeom.y, { buttons: 1, button: 'left' })
    await sleep(600)
  }
  const ajStart1 = await viewStart(cdp)
  if (ajGeom !== null) {
    await mouse(cdp, 'mouseMoved', ajGeom.trackRight - 100, ajGeom.y, { buttons: 1, button: 'left' })
    await sleep(150)
  }
  const ajStart2 = await viewStart(cdp)
  await sleep(250)
  const ajStart3 = await viewStart(cdp)
  if (ajGeom !== null) {
    await mouse(cdp, 'mouseReleased', ajGeom.trackRight - 100, ajGeom.y, { buttons: 0 })
    await sleep(120)
  }
  assert(
    checks,
    'BI.aj 拖真实块贴右缘 → 视口向右平移；指针退回 100px 后不再移动',
    ajGeom !== null &&
      ajStart1 - ajStart0 >= 200 &&
      Math.abs(ajStart3 - ajStart2) <= 2,
    JSON.stringify({ ajGeom, ajStart0, ajStart1, ajStart2, ajStart3 }),
  )

  // BI.x 阶段二：删掉首行，使首可见行无字位 → 无选中按 ↓ 游标为 null
  await ev(cdp, `__lrc.store.getState().removeLine(${J(visibleX[0])})`)
  await ev(cdp, '__lrc.store.getState().clearLineSelection()')
  await keyPress(cdp, 'ArrowDown', 'ArrowDown', 40)
  const xSel2 = await ev(cdp, '__lrc.sel()')
  const xCursor2 = await ev(cdp, '__lrc.wordCursor()')
  const visibleX2 = await ev(cdp, '__lrc.visibleIds()')
  assert(
    checks,
    'BI.x 无选中按 ↓ → 首可见行（有字位落首字；无字位游标 null）',
    visibleX[0] === l0 &&
      xSel1.activeLineId === l0 &&
      xCursor1 !== null && xCursor1.lineId === l0 && xCursor1.wordIndex === 0 &&
      xSel2.activeLineId === visibleX2[0] &&
      xCursor2 === null,
    JSON.stringify({ visibleX, xSel1, xCursor1, visibleX2, xSel2, xCursor2 }),
  )

  await ev(cdp, '__lrc.updateSettings({ snapEnabled: true })')
}
