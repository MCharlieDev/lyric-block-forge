// harness/tests/BY.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B7），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, dragBlock, keyPress, mouse } from '../lib/app.mjs'
import { fmt3, timecodeMs } from './_shared.mjs'

// BY. 拖拽中块内 / 列表时间戳实时跟随位移（只写 DOM 文本，零 React 重渲染）
export default async function testBY(cdp, checks) {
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
