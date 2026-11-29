// harness/tests/Q.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, keyPress } from '../lib/app.mjs'

// Q. 多选删除：一条日志 / 一次撤销 / Backspace 别名
export default async function testQ(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  const u = await ev(cdp, `__lrc.addBlank('未打轴Q')`)
  await sleep(80)

  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  await clickBlock(cdp, u, MOD.ctrl)
  const setup = await ev(cdp, '__lrc.sel()')
  assert(checks, 'Q.setup 选中 [l0,l1,u]', eq(setup.lineIds, [l0, l1, u]), J(setup))

  const visibleBefore = await ev(cdp, '__lrc.visibleIds()')
  const timesL0Before = await ev(cdp, `__lrc.times(${J(l0)})`)
  const n0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const last = await ev(cdp, '__lrc.last()')
  const visibleAfter = await ev(cdp, '__lrc.visibleIds()')
  const selAfter = await ev(cdp, '__lrc.sel()')

  assert(checks, 'Q.删除恰好一条日志', n1 === n0 + 1, `${n0} -> ${n1}`)
  assert(checks, 'Q.kind=remove-line', last.kind === 'remove-line', last.kind)
  assert(checks, 'Q.scope 含 3 行', eq(last.scope.lineIds.slice().sort(), [l0, l1, u].sort()), J(last.scope.lineIds))
  assert(checks, 'Q.三行移出可见集', !visibleAfter.includes(l0) && !visibleAfter.includes(l1) && !visibleAfter.includes(u), `${J(visibleBefore)} -> ${J(visibleAfter)}`)
  assert(checks, 'Q.保留 l2/l3', visibleAfter.includes(l2) && visibleAfter.includes(l3), J(visibleAfter))
  assert(checks, 'Q.移除集含未打轴行（类型无关）', visibleBefore.includes(u) && !visibleAfter.includes(u), `${J(visibleBefore)} -> ${J(visibleAfter)}`)
  assert(checks, 'Q.选区全清（anchor 亦在删除集）', selAfter.lineIds.length === 0 && selAfter.activeLineId === null && selAfter.anchorLineId === null, J(selAfter))

  // 一次撤销整组复原（undo 只改状态，不减日志长度）
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(40)
  const visibleUndo = await ev(cdp, '__lrc.visibleIds()')
  const timesL0Undo = await ev(cdp, `__lrc.times(${J(l0)})`)
  const lastUndo = await ev(cdp, '__lrc.last()')
  assert(checks, 'Q.一次撤销 → 三行复原', visibleUndo.includes(l0) && visibleUndo.includes(l1) && visibleUndo.includes(u), J(visibleUndo))
  assert(checks, 'Q.撤销 → l0 时间戳复原', eq(timesL0Undo, timesL0Before), `${J(timesL0Before)} -> ${J(timesL0Undo)}`)
  assert(checks, 'Q.撤销 → remove-line 记录置 undone', lastUndo.kind === 'remove-line' && lastUndo.status === 'undone', `${lastUndo.kind} ${lastUndo.status}`)

  // Backspace 别名（在撤销复原的状态上）
  await clickBlock(cdp, l2)
  await clickBlock(cdp, l3, MOD.ctrl)
  const b0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Backspace', 'Backspace', 8)
  const b1 = await ev(cdp, '__lrc.logLen()')
  const lastB = await ev(cdp, '__lrc.last()')
  assert(checks, 'Q.Backspace → 一条 remove-line', lastB.kind === 'remove-line' && b1 === b0 + 1, `${lastB.kind} ${b0} -> ${b1}`)
  assert(checks, 'Q.Backspace scope=[l2,l3]', eq(lastB.scope.lineIds.slice().sort(), [l2, l3].sort()), J(lastB.scope.lineIds))
}
