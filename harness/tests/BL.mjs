// harness/tests/BL.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B4），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, dragBlockEdge } from '../lib/app.mjs'
import { setView } from '../lib/gestures.mjs'

/**
 * BL：行首拖动接吸附——吸附候选含「本行字级时间」。
 *
 * 覆盖：拖行首靠近本行首字（12008）时被吸附并显示辅助线；松手后行首与首字重合，
 * 且推土机判定 `字级 < 行首` 为 false，字级原样保留、delta 只有行首一项；
 * 对照：关吸附后越过首字，首字被推平到新行首。
 */
export default async function testBL(cdp, checks) {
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
  // 固定基线：行首 12120、首字 12008（在行首左侧 112ms）、次字 13343。
  // 新不变量（行级 = min 字级）下，先写字级会被自动拉平行级，故先写字级、再手动落行首。
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(id)})`)
  await ev(cdp, `__lrc.store.getState().stampWordAt(${J(id)}, 0, 12008)`)
  await ev(cdp, `__lrc.store.getState().stampWordAt(${J(id)}, 1, 13343)`)
  await ev(cdp, `__lrc.store.getState().stampLine(${J(id)}, 12120)`)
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
