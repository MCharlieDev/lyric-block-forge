// harness/tests/AJ.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

// AJ. 字级输入框走同一套解析：纯数字 = 秒（不是毫秒）
export default async function testAJ(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)

  // setup：l0 已打行级轴，字级框可用；两个槽位初值 00:12.008 / 00:13.600
  assert(checks, 'AJ.setup 行时间 [12120]（字级框可用）', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AJ.setup 2 个字级槽位', (await ev(cdp, '__lrc.wordInputCount()')) === 2, String(await ev(cdp, '__lrc.wordInputCount()')))
  assert(checks, 'AJ.setup 字级框未禁用', (await ev(cdp, '__lrc.wordInputs()[0].disabled')) === false, 'disabled')
  assert(checks, 'AJ.setup 字级初值 00:12.008 / 00:13.600', (await ev(cdp, '__lrc.wordInputValue(0)')) === '00:12.008' && (await ev(cdp, '__lrc.wordInputValue(1)')) === '00:13.600', `${J(await ev(cdp, '__lrc.wordInputValue(0)'))} ${J(await ev(cdp, '__lrc.wordInputValue(1)'))}`)

  // 纯数字 13 = 13 秒（不是 13 毫秒）——与行级共用 parseTimeInput
  await ev(cdp, `__lrc.setWordInput(0, '13')`)
  await sleep(30)
  assert(checks, 'AJ.编辑期间保持原文 13（不改写）', (await ev(cdp, '__lrc.wordInputValue(0)')) === '13', J(await ev(cdp, '__lrc.wordInputValue(0)')))

  const n0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  assert(checks, 'AJ.保存落一条日志', (await ev(cdp, '__lrc.logLen()')) === n0 + 1, `${n0}`)
  assert(checks, 'AJ.13 = 13000ms（另一字级不变）', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [13000, 13600]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))

  // 重开弹窗 → 归一化呈现 00:13.000
  await openLineSheet(cdp, 0)
  assert(checks, 'AJ.保存后字级归一化呈现 00:13.000', (await ev(cdp, '__lrc.wordInputValue(0)')) === '00:13.000', J(await ev(cdp, '__lrc.wordInputValue(0)')))
  await ev(cdp, '__lrc.closeDialog()')
}
