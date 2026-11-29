// harness/tests/S.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, keyPress } from '../lib/app.mjs'

// S. 多选删除落点：Delete/Backspace 直接落「无选中」（三字段全清），不挑最近剩余行
export default async function testS(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1, l2] = ids

  // S1: 多选 + anchor 在删除集 → 三条引用全清
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const setup1 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'S1.setup [l0,l1] anchor=l1', eq(setup1.lineIds, [l0, l1]) && setup1.anchorLineId === l1, J(setup1))
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  const after1 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'S1.全删 → {lineIds:[],active:null,anchor:null}', after1.lineIds.length === 0 && after1.activeLineId === null && after1.anchorLineId === null, J(after1))

  // 复原 S1 的删除，让后续用例仍有足够可见行可选
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(40)

  // S2: anchor 经 Ctrl-toggle 移出选中集（仍可见）→ 多选删除后 anchor 同样清空（不再保留）
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  await clickBlock(cdp, l2, MOD.ctrl)
  await clickBlock(cdp, l2, MOD.ctrl) // 减选 l2 → lineIds=[l0,l1]，anchor 重设为 l2（可见、不在选中集）
  const setup2 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'S2.setup lineIds=[l0,l1] anchor=l2', eq(setup2.lineIds, [l0, l1]) && setup2.anchorLineId === l2, J(setup2))
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  const after2 = await ev(cdp, '__lrc.sel()')
  const vis2 = await ev(cdp, '__lrc.visibleIds()')
  assert(checks, 'S2.多选删除 → lineIds 清空、active=null', after2.lineIds.length === 0 && after2.activeLineId === null, J(after2))
  assert(checks, 'S2.anchor 也清空 =null（不挑最近剩余、不保留）', after2.anchorLineId === null, `${J(after2)} visible=${J(vis2)}`)

  // S3: 单行选区 Delete → 落点与多选删除一致（直接无选中）
  await clickBlock(cdp, l2)
  const setup3 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'S3.setup 单行选区 [l2]', eq(setup3.lineIds, [l2]), J(setup3))
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  const after3 = await ev(cdp, '__lrc.sel()')
  const vis3 = await ev(cdp, '__lrc.visibleIds()')
  assert(checks, 'S3.单行删除 → {lineIds:[],active:null,anchor:null}（与多选一致）', after3.lineIds.length === 0 && after3.activeLineId === null && after3.anchorLineId === null, J(after3))
  assert(checks, 'S3.单行删除：l2 移出可见集', !vis3.includes(l2), `${J(vis3)}`)
}
