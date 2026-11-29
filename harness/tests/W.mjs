// harness/tests/W.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { exportRows } from './_shared.mjs'

// W. 删除行不导出；文本编辑仍反映
export default async function testW(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  const l1text = await ev(cdp, `__lrc.state().document.lines.find(function(l){return l.id===${J(l1)}}).text`)

  await ev(cdp, `__lrc.store.getState().removeLine(${J(l1)})`)
  await sleep(40)
  const afterDel = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'W.删除后导出 3 行', afterDel.slice(1).length === 3, J(afterDel))
  assert(checks, 'W.被删行的文本不出现在导出中', !afterDel.join('\n').includes(l1text), `want-missing=${J(l1text)}`)

  const edited = '改过的第一行'
  // 固化既有行为：editLineText 触发 clearWordTimestamps（src 既有逻辑），
  // 非本轮设计决定；将来若要"只改错别字不动字级"，需回看此处。
  await ev(cdp, `__lrc.store.getState().editLineText(${J(l0)}, { text: ${J(edited)} })`)
  await sleep(40)
  const afterEdit = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'W.文本编辑反映到导出', afterEdit.join('\n').includes(edited), J(afterEdit))
  assert(checks, 'W.编辑后仍保留行级时间标签', afterEdit.some((s) => s.startsWith('[00:12.120]') && s.indexOf(edited) >= 0), J(afterEdit))
}
