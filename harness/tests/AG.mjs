// harness/tests/AG.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

// AG. 非法输入被拒：红框 / aria-invalid / 保存禁用 / 不落盘
export default async function testAG(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  const n0 = await ev(cdp, '__lrc.logLen()')

  // 秒 >= 60 非法
  await ev(cdp, `__lrc.setLineTimeInput('00:75')`)
  await sleep(30)
  assert(checks, 'AG.00:75 → aria-invalid=true', (await ev(cdp, '__lrc.lineTimeInvalid()')) === true, 'invalid')
  assert(checks, 'AG.00:75 → 保存禁用', (await ev(cdp, '__lrc.dialogSaveDisabled()')) === true, 'disabled')

  // 完全无法解析
  await ev(cdp, `__lrc.setLineTimeInput('abc')`)
  await sleep(30)
  assert(checks, 'AG.abc → aria-invalid=true', (await ev(cdp, '__lrc.lineTimeInvalid()')) === true, 'invalid')
  assert(checks, 'AG.abc → 保存禁用', (await ev(cdp, '__lrc.dialogSaveDisabled()')) === true, 'disabled')

  // 点禁用按钮不触发 onClick → 零落盘
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(40)
  assert(checks, 'AG.非法 → 零落盘', (await ev(cdp, '__lrc.logLen()')) === n0, `${n0}`)
  assert(checks, 'AG.非法 → 行时间不变 [12120]', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))

  // 改回合法 → 提示消失、保存可用
  await ev(cdp, `__lrc.setLineTimeInput('00:20.000')`)
  await sleep(30)
  assert(checks, 'AG.合法 → aria-invalid=false 且保存可用', (await ev(cdp, '__lrc.lineTimeInvalid()')) === false && (await ev(cdp, '__lrc.dialogSaveDisabled()')) === false, 'ok')
  await ev(cdp, '__lrc.closeDialog()')
}
