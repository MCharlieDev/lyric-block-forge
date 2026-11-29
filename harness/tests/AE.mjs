// harness/tests/AE.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

// AE. 清空行级时间：只清时间，保留字级切分（弹窗槽位仍在，显示未打轴）
export default async function testAE(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)

  // setup：l0 有行时间 + 2 个字级
  assert(checks, 'AE.setup 行时间 [12120]', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AE.setup 字级 [12008,13600]', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))

  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  assert(checks, 'AE.空串合法（非 aria-invalid）', (await ev(cdp, '__lrc.lineTimeInvalid()')) === false, 'invalid')
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  // 保存前确认（l0 有字级时间，清行级会连带清字级）：点「继续保存」放行
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)

  const last = await ev(cdp, '__lrc.last()')
  assert(checks, 'AE.落一条 manual-timestamp', last.kind === 'manual-timestamp', J(last.kind))
  assert(checks, 'AE.delta.mode = clear-timestamps', last.delta && last.delta.mode === 'clear-timestamps', J(last.delta))
  assert(checks, 'AE.清空后行时间 []', eq(await ev(cdp, `__lrc.times(${J(l0)})`), []), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AE.清空后字级时间全 null', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [null, null]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))

  // 保留切分的关键证据：重开弹窗仍有 2 个槽位（deriveVisibleLines 未抹掉 wordTimestamps）
  await openLineSheet(cdp, 0)
  assert(checks, 'AE.重开弹窗仍有 2 个字级槽位（切分保留）', (await ev(cdp, '__lrc.wordInputCount()')) === 2, String(await ev(cdp, '__lrc.wordInputCount()')))
  assert(checks, 'AE.字级槽位显示未打轴（空值）', (await ev(cdp, '__lrc.wordInputValue(0)')) === '' && (await ev(cdp, '__lrc.wordInputValue(1)')) === '', `${J(await ev(cdp, '__lrc.wordInputValue(0)'))} ${J(await ev(cdp, '__lrc.wordInputValue(1)'))}`)
  assert(checks, 'AE.行级框显示未打轴（空值）', (await ev(cdp, '__lrc.lineTimeInputValue()')) === '', J(await ev(cdp, '__lrc.lineTimeInputValue()')))
  await ev(cdp, '__lrc.closeDialog()')
}
