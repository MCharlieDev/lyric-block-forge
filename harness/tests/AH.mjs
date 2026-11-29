// harness/tests/AH.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { exportRows, openLineSheet } from './_shared.mjs'

// AH. 导出防复活：清空后该行导出为纯文本（无行级 / 字级标签）
export default async function testAH(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  const l0text = await ev(cdp, `__lrc.state().document.lines.find(function(l){return l.id===${J(l0)}}).text`)

  const before = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'AH.清空前 l0 带行级标签', before.some((s) => s.startsWith('[00:12.120]')), J(before))
  assert(checks, 'AH.清空前 l0 带字级标签', before.some((s) => s.indexOf('<00:12.008>') >= 0), J(before))

  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  // 保存前确认（l0 有字级时间）：点「继续保存」放行
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)

  const after = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  const row = after.find((s) => s.indexOf(l0text) >= 0)
  assert(checks, 'AH.清空后 l0 导出为原文纯文本', row === l0text, J(row))
  assert(checks, 'AH.清空后无行级标签（防复活）', typeof row === 'string' && !/^\[\d{2}:\d{2}/.test(row), J(row))
  assert(checks, 'AH.清空后无字级标签（防复活）', typeof row === 'string' && row.indexOf('<') < 0, J(row))
  assert(checks, 'AH.清空后导出仍 4 行歌词', after.slice(1).length === 4, J(after))
}
