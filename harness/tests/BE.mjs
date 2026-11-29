// harness/tests/BE.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B3），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, chipLeftExpr, dragBlockEdge, wordInnerTransformExpr } from '../lib/app.mjs'
import { setView } from '../lib/gestures.mjs'

/* -------- BE：行首拖动（推土机）——热区改行首、拖动中字卡不动、松手推平被越过的字卡 -------- */
export default async function testBE(cdp, checks) {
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
