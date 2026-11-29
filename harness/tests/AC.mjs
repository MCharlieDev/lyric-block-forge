// harness/tests/AC.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

// AC. 行级输入纯数字 = 秒；保存后才换算并归一化呈现
export default async function testAC(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  assert(checks, 'AC.弹窗打开', (await ev(cdp, '__lrc.dialogOpen()')) === true, 'dialog')

  // 初值 = 回放行时间 00:12.120（不是文档基线，也不是行级数组下标）
  const init = await ev(cdp, '__lrc.lineTimeInputValue()')
  assert(checks, 'AC.行级初值 = 回放值 00:12.120', init === '00:12.120', J(init))

  // 纯数字 125 = 125 秒（不是 125 毫秒）
  await ev(cdp, `__lrc.setLineTimeInput('125')`)
  await sleep(30)
  assert(checks, 'AC.125 合法（非 aria-invalid）', (await ev(cdp, '__lrc.lineTimeInvalid()')) === false, 'invalid')
  assert(checks, 'AC.编辑期间保持原文 125（不改写）', (await ev(cdp, '__lrc.lineTimeInputValue()')) === '125', J(await ev(cdp, '__lrc.lineTimeInputValue()')))

  const n0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const t = await ev(cdp, `__lrc.times(${J(l0)})`)
  assert(checks, 'AC.保存落一条日志', n1 === n0 + 1, `${n0} -> ${n1}`)
  assert(checks, 'AC.125 秒 = 125000ms', eq(t, [125000]), J(t))

  // 重开弹窗 → 归一化呈现 02:05.000（大数进位）
  await openLineSheet(cdp, 0)
  const shown = await ev(cdp, '__lrc.lineTimeInputValue()')
  assert(checks, 'AC.保存后归一化呈现 02:05.000', shown === '02:05.000', J(shown))
  await ev(cdp, '__lrc.closeDialog()')
}
