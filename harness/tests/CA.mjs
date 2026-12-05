import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { moveTo, pressAt, releaseAt, setView } from '../lib/gestures.mjs'

/**
 * CA：字级虚拟时间（只渲染、不落盘）。
 *
 * - 未打轴的字卡按「行级虚拟起点 + i × WORD_CUT_DEFAULT_GAP_MS」获得排布坐标；
 * - 真实时间仍优先，虚拟值不写 document / 日志 / 导出；
 * - 虚拟卡 pointerdown 直接退还：不写 wordCursor，也不升级成整块拖动。
 *
 * 每组用例只落一条复合断言：条件全部写在布尔表达式里，失败详情带完整中间量。
 */
export default async function testCA(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  const blockMs = await ev(cdp, '__lrc.defaultBlockMs()')
  const gapMs = await ev(cdp, '__lrc.wordCutGapMs()')

  const textOf = (id) =>
    ev(
      cdp,
      `__lrc.store.getState().document.lines.find(function(l){return l.id===${J(id)}}).text`,
    )

  /** 按 document 顺序把一行等分成 count 段后提交切分。 */
  const splitInto = async (id, count, options) => {
    const text = await textOf(id)
    const segs = []
    for (let i = 0; i < count; i += 1) {
      const start = Math.floor((text.length * i) / count)
      const end = Math.floor((text.length * (i + 1)) / count)
      segs.push({ start, end, text: text.slice(start, end) })
    }
    const args = options === undefined ? '' : `, ${J(options)}`
    return ev(
      cdp,
      `__lrc.store.getState().commitWordSegments(${J(id)}, ${J(segs)}${args})`,
    )
  }

  /** 按文本下标读回放层字级时间（document 行看不到应用内切分出来的字）。 */
  const wordAt = (id, index) =>
    ev(
      cdp,
      `(function(){var v=__lrc.store.getState().replay.wordTimestamps[${J(id)}+'#'+${index}];return v===undefined?null:v})()`,
    )

  // ---------- CA.a：全未打轴行（无行级、4 字）→ 首字落行级虚拟起点，后续 +200 ----------
  await splitInto(l2, 4)
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l2)})`)
  await sleep(120)

  // 剩余已打轴块的最大 start + DEFAULT_BLOCK_MS = 该未打轴行的行级虚拟起点
  const startsA = await ev(
    cdp,
    `(${J(ids)}).map(function(id){var t=__lrc.times(id);return t.length>0?t[0]:null})`,
  )
  const timedA = startsA.filter((value) => value !== null)
  const startA = Math.max(...timedA) + blockMs

  // ppms ≥ 0.3 才进入放大态（字卡渲染）；28200 处视口起点能被夹紧到 30800-2600
  await setView(cdp, 28200, 2600)
  await sleep(80)
  const chipsA = await ev(cdp, `__lrc.chipVirtualTimes(${J(l2)})`)
  const expectedA = [0, 1, 2, 3].map((index) => startA + index * gapMs)
  const orderA =
    chipsA !== null &&
    JSON.stringify(chipsA.map((chip) => chip.indices[0])) === JSON.stringify([0, 1, 2, 3]) &&
    chipsA.every((chip, index) => index === 0 || chip.left > chipsA[index - 1].left)

  // 虚拟卡 pointerdown 必须直接退还：不写游标、不升级成整块拖动、不改行级时间
  const chipRectA = await ev(cdp, `__lrc.chipRect(${J(l2)}, 0)`)
  const timesBeforePress = await ev(cdp, `__lrc.times(${J(l2)})`)
  const logBeforePress = await ev(cdp, '__lrc.logLen()')
  const cursorBeforePress = await ev(cdp, '__lrc.wordCursor()')
  await pressAt(cdp, chipRectA.x, chipRectA.y)
  await moveTo(cdp, chipRectA.x + 20, chipRectA.y)
  await sleep(60)
  await releaseAt(cdp, chipRectA.x + 20, chipRectA.y)
  await sleep(80)
  const timesAfterPress = await ev(cdp, `__lrc.times(${J(l2)})`)
  const logAfterPress = await ev(cdp, '__lrc.logLen()')
  const cursorAfterPress = await ev(cdp, '__lrc.wordCursor()')

  assert(
    checks,
    'CA.a 4 卡全虚拟、首字=行级起点后续+200、DOM 顺序单调、按下拖动不改行级/日志/游标',
    chipsA !== null &&
      chipsA.length === 4 &&
      chipsA.every((chip) => chip.virtual === true) &&
      JSON.stringify(chipsA.map((chip) => chip.virtualTime)) === JSON.stringify(expectedA) &&
      orderA &&
      JSON.stringify(timesAfterPress) === JSON.stringify(timesBeforePress) &&
      logAfterPress === logBeforePress &&
      JSON.stringify(cursorAfterPress) === JSON.stringify(cursorBeforePress),
    JSON.stringify({
      expectedA,
      chipsA,
      timesBeforePress,
      timesAfterPress,
      logBeforePress,
      logAfterPress,
      cursorBeforePress,
      cursorAfterPress,
    }),
  )

  // ---------- CA.b：行级 10000、字级 [5000, null, null, null] ----------
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l1)})`)
  await splitInto(l1, 4, {
    times: [5000, 5200, 5400, 5600],
    placementStartMs: 10000,
  })
  for (const index of [1, 2, 3]) {
    await ev(cdp, `__lrc.absWord(${J(l1)}, ${index}, null)`)
  }
  await sleep(100)

  const timesB = await ev(cdp, `__lrc.times(${J(l1)})`)
  const wordsB = await Promise.all([0, 1, 2, 3].map((index) => wordAt(l1, index)))
  await setView(cdp, 9000, 2600)
  await sleep(80)
  const chipsB = await ev(cdp, `__lrc.chipVirtualTimes(${J(l1)})`)
  const byIndexB = {}
  for (const chip of chipsB || []) byIndexB[chip.indices[0]] = chip

  assert(
    checks,
    'CA.b 行级 10000、仅首字真实 5000、其余 3 字虚拟为 10200 / 10400 / 10600',
    JSON.stringify(timesB) === JSON.stringify([10000]) &&
      JSON.stringify(wordsB) === JSON.stringify([5000, null, null, null]) &&
      byIndexB[0] !== undefined &&
      byIndexB[0].virtual === false &&
      byIndexB[0].timeMs === '5000' &&
      byIndexB[1] !== undefined &&
      byIndexB[2] !== undefined &&
      byIndexB[3] !== undefined &&
      [byIndexB[1], byIndexB[2], byIndexB[3]].every((chip) => chip.virtual === true) &&
      JSON.stringify([byIndexB[1].virtualTime, byIndexB[2].virtualTime, byIndexB[3].virtualTime]) ===
        JSON.stringify([10200, 10400, 10600]),
    JSON.stringify({ timesB, wordsB, chipsB }),
  )

  // ---------- CA.c：虚拟块与真实块混排，4 卡不越过下一块起点 ----------
  await ev(cdp, `__lrc.store.getState().clearLineTime(${J(l3)})`)
  await sleep(100)
  // l3 清空后 l2 成为首个未打轴行：虚拟起点 = 剩余已打轴行的最大 start + DEFAULT_BLOCK_MS。
  // 必须先把这个起点挪进视口，否则横向虚拟滚动不会渲染该块（与 CA.a 同理）。
  const startsAllC = await ev(
    cdp,
    `(${J(ids)}).map(function(id){var t=__lrc.times(id);return t.length>0?t[0]:null})`,
  )
  const timedAllC = startsAllC.filter((value) => value !== null)
  const expectedStartC = Math.max(...timedAllC) + blockMs
  await setView(cdp, expectedStartC - 200, 2600)
  await sleep(100)
  const chipsC = await ev(cdp, `__lrc.chipVirtualTimes(${J(l2)})`)
  const firstC = chipsC && chipsC.length > 0 ? chipsC[0].virtualTime : null
  const timedStartsC = await ev(
    cdp,
    `[${J(l0)}, ${J(l1)}].map(function(id){var t=__lrc.times(id);return t.length>0?t[0]:0})`,
  )

  assert(
    checks,
    'CA.c 虚拟块 4 卡全虚拟、起点=剩余已打轴最大值+2500、均不越过下一块起点',
    chipsC !== null &&
      chipsC.length === 4 &&
      chipsC.every((chip) => chip.virtual === true) &&
      firstC === expectedStartC &&
      firstC > Math.max(...timedStartsC) &&
      chipsC.every((chip) => chip.virtualTime < firstC + blockMs),
    JSON.stringify({ expectedStartC, firstC, timedStartsC, chipsC, blockMs }),
  )

  // ---------- CA.d：不落盘 / 日志不增 / 导出不含虚拟时间 ----------
  const docWordsD = await ev(
    cdp,
    `JSON.stringify(__lrc.store.getState().document.lines.find(function(l){return l.id===${J(l1)}}).wordTimestamps)`,
  )
  const logBeforeRender = await ev(cdp, '__lrc.logLen()')
  await setView(cdp, 9000, 2600)
  await sleep(100)
  const logAfterRender = await ev(cdp, '__lrc.logLen()')
  const docWordsAfterD = await ev(
    cdp,
    `JSON.stringify(__lrc.store.getState().document.lines.find(function(l){return l.id===${J(l1)}}).wordTimestamps)`,
  )
  const exportD = await ev(cdp, '__lrc.buildExport(0)')
  const wordsD = await Promise.all([0, 1, 2, 3].map((index) => wordAt(l1, index)))

  assert(
    checks,
    'CA.d 虚拟值不落盘：document 未写、渲染不写日志、回放字级不变、导出不含 10200/10400/10600',
    docWordsD === docWordsAfterD &&
      logAfterRender === logBeforeRender &&
      JSON.stringify(wordsD) === JSON.stringify([5000, null, null, null]) &&
      !/10200|10400|10600/.test(exportD),
    JSON.stringify({ docWordsD, docWordsAfterD, logBeforeRender, logAfterRender, wordsD, exportD }),
  )
}
