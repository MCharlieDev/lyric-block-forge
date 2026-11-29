// harness/tests/AD.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

// AD. 归一化时机：编辑与失焦都不改写原文，保存时才归一化（共用解析函数）
export default async function testAD(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)

  // 非零填充的 mm:ss（1:5）—— 若在失焦时归一化，会被改写成 01:05.000
  await ev(cdp, `__lrc.setLineTimeInput('1:5')`)
  await sleep(30)
  assert(checks, 'AD.编辑期间原文 1:5', (await ev(cdp, '__lrc.lineTimeInputValue()')) === '1:5', J(await ev(cdp, '__lrc.lineTimeInputValue()')))
  // 聚焦再失焦：仍不得改写
  await ev(cdp, `(function(){ var el = __lrc.lineTimeInputEl(); el.focus(); el.blur(); return true; })()`)
  await sleep(30)
  assert(checks, 'AD.失焦仍为原文 1:5（归一化推迟到保存）', (await ev(cdp, '__lrc.lineTimeInputValue()')) === '1:5', J(await ev(cdp, '__lrc.lineTimeInputValue()')))

  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  const t = await ev(cdp, `__lrc.times(${J(l0)})`)
  assert(checks, 'AD.1:5 = 65000ms', eq(t, [65000]), J(t))
  await openLineSheet(cdp, 0)
  assert(checks, 'AD.保存后归一化呈现 01:05.000', (await ev(cdp, '__lrc.lineTimeInputValue()')) === '01:05.000', J(await ev(cdp, '__lrc.lineTimeInputValue()')))
  await ev(cdp, '__lrc.closeDialog()')
}
