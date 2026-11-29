// harness/tests/BI.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B3），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, keyPress, mouse } from '../lib/app.mjs'
import { setView } from '../lib/gestures.mjs'

/**
 * BI：字级空格打轴（文本流游标）。
 *
 * 底层只有一套游标逻辑，与缩放 / 卡片形态无关；本组同时覆盖
 * 「未打轴行首字联动行级」「末字换行」「上下键按字跳」「缩小态高亮与按键」。
 */
export default async function testBI(cdp, checks) {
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
