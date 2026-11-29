// harness/tests/T.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, deleteRow } from '../lib/app.mjs'

// T. 多选上下文 + 单行按钮删除：集合逐次收缩、无幽灵引用
// 守第一批已修的「删行同步集合」不变量（走单行 removeLine）。
// 落点与 Delete 路径（removeLines → 直接无选中）**不同**：这里是 removeLine 的
// 「active 落最近剩余、anchor 未被删则保留」，两条路径不得合并断言。
export default async function testT(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2, l3] = ids
  const u = await ev(cdp, `__lrc.addBlank('T未打轴')`)
  await sleep(80)

  // ---- T1：active 非 B（active=C=u），删 B=l1 → B 出集合、active 保持不变 ----
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  await clickBlock(cdp, u, MOD.ctrl)
  const setup1 = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'T1.setup 选中 [A=l0,B=l1,C=u]（含未打轴）且 active=C(u)',
    eq(setup1.lineIds, [l0, l1, u]) && setup1.activeLineId === u,
    J(setup1),
  )

  const vis0 = await ev(cdp, '__lrc.visibleIds()')
  const idxL1 = vis0.indexOf(l1)
  const n0 = await ev(cdp, '__lrc.logLen()')
  const path1 = await deleteRow(cdp, idxL1)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const last1 = await ev(cdp, '__lrc.last()')
  const vis1 = await ev(cdp, '__lrc.visibleIds()')
  const sel1 = await ev(cdp, '__lrc.sel()')

  assert(checks, 'T1.删除恰好一条 remove-line', n1 === n0 + 1 && last1.kind === 'remove-line', `path=${path1} ${n0} -> ${n1} kind=${last1.kind}`)
  assert(checks, 'T1.scope.lineIds 只含 B(l1)', eq(last1.scope.lineIds, [l1]), J(last1.scope.lineIds))
  assert(checks, 'T1.B(l1) 被删（移出可见集）', !vis1.includes(l1), `${J(vis0)} -> ${J(vis1)}`)
  assert(checks, 'T1.selection.lineIds=[A,C]（B 不留残影）', eq(sel1.lineIds.slice().sort(), [l0, u].sort()), J(sel1.lineIds))
  assert(checks, 'T1.active 非 B → 保持不变 = C(u)', sel1.activeLineId === u, J(sel1))

  // 复原 T1 的删除（供 T2 复用 l1 可见）
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(40)
  const visRestored = await ev(cdp, '__lrc.visibleIds()')
  assert(checks, 'T1.撤销复原 B(l1)', visRestored.includes(l1), J(visRestored))

  // ---- T2：active 为 B（active=l1），连续删 C=u、再删 B=l1 → 集合逐次收缩、无残留已删 id ----
  await clickBlock(cdp, l0)
  await clickBlock(cdp, u, MOD.ctrl)
  await clickBlock(cdp, l1, MOD.ctrl)
  const setup2 = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'T2.setup 选中 [A=l0,C=u,B=l1] 且 active=B(l1)',
    eq(setup2.lineIds, [l0, u, l1]) && setup2.activeLineId === l1,
    J(setup2),
  )

  const vis2a = await ev(cdp, '__lrc.visibleIds()')
  const idxU = vis2a.indexOf(u)
  const path2 = await deleteRow(cdp, idxU)
  const vis2b = await ev(cdp, '__lrc.visibleIds()')
  const sel2b = await ev(cdp, '__lrc.sel()')
  assert(checks, 'T2.先删 C(u)：集合收缩为 [A,B]', eq(sel2b.lineIds.slice().sort(), [l0, l1].sort()), `path=${path2} ${J(sel2b.lineIds)}`)
  assert(checks, 'T2.先删 C(u)：无 u 残留、active=B(l1) 不变', !sel2b.lineIds.includes(u) && sel2b.activeLineId === l1, J(sel2b))
  assert(checks, 'T2.C(u) 移出可见集', !vis2b.includes(u), `${J(vis2a)} -> ${J(vis2b)}`)

  const idxL1b = vis2b.indexOf(l1)
  const n2 = await ev(cdp, '__lrc.logLen()')
  const path3 = await deleteRow(cdp, idxL1b)
  const n3 = await ev(cdp, '__lrc.logLen()')
  const last3 = await ev(cdp, '__lrc.last()')
  const vis2c = await ev(cdp, '__lrc.visibleIds()')
  const sel2c = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'T2.再删 B(l1)：恰好一条 remove-line、scope 只含 l1',
    n3 === n2 + 1 && last3.kind === 'remove-line' && eq(last3.scope.lineIds, [l1]),
    `path=${path3} ${n2} -> ${n3} kind=${last3.kind} scope=${J(last3.scope.lineIds)}`,
  )
  assert(checks, 'T2.再删 B(l1)：集合收缩为 [A=l0]', eq(sel2c.lineIds, [l0]), J(sel2c))
  assert(checks, 'T2.无残留已删 id（u/l1 均不在集合）', !sel2c.lineIds.includes(u) && !sel2c.lineIds.includes(l1), J(sel2c))
  assert(checks, 'T2.active 为 B → 落到相邻剩余可见行 = A(l0)', sel2c.activeLineId === l0, `${J(sel2c)} visible=${J(vis2c)}`)
  assert(
    checks,
    'T2.visible 仅剩 l0/l2/l3（u、l1 已删）',
    vis2c.includes(l0) && vis2c.includes(l2) && vis2c.includes(l3) && !vis2c.includes(u) && !vis2c.includes(l1),
    J(vis2c),
  )
}
