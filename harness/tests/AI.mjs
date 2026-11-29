// harness/tests/AI.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

// AI. 日志展示：清空显示「清空时间戳」，不得显示「无时间变化」
export default async function testAI(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(100)
  // 保存前确认（l0 有字级时间）：点「继续保存」放行
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)

  const entry = await ev(cdp, '__lrc.last()')
  assert(checks, 'AI.清空落一条 manual-timestamp（不新增 kind）', entry.kind === 'manual-timestamp', J(entry.kind))
  const ok = await ev(cdp, `__lrc.expandLogEntry(${J(entry.id)})`)
  assert(checks, 'AI.日志条目可展开', ok === true, J(ok))
  await sleep(60)
  const txt = await ev(cdp, `__lrc.logEntryText(${J(entry.id)})`)
  assert(checks, 'AI.展开显示「清空时间戳」', typeof txt === 'string' && txt.indexOf('清空时间戳') >= 0, J(txt))
  assert(checks, 'AI.不显示「无时间变化」', typeof txt === 'string' && txt.indexOf('无时间变化') < 0, J(txt))
}
