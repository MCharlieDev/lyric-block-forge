// harness/tests/AF.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

// AF. 清空一步撤销：行时间与字级时间一并复原（一条记录内完成）
export default async function testAF(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  // 保存前确认（l0 有字级时间）：点「继续保存」放行
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)

  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(60)
  assert(checks, 'AF.一步撤销 → 行时间复原 [12120]', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AF.一步撤销 → 字级复原 [12008,13600]', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))
}
