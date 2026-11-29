// harness/tests/BD.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { exportRows, fmt3, stripTags } from './_shared.mjs'

// BD. 字级清空导出 —— D4 链式向前继承：首字落行级 / 中间字落前一有效字 / 整行全清仍带标签 /
//     链头无行级时跳过该字标签但保留文本
export default async function testBD(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  const l0text = await ev(cdp, `__lrc.state().document.lines.find(function(l){return l.id===${J(l0)}}).text`)
  const lineTime = (await ev(cdp, `__lrc.times(${J(l0)})`))[0]
  const w = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  const w0 = w[0]
  const w1 = w[1]
  // 该行导出文本：行级前缀 + 字级标签，故用「去标签后按文本匹配」
  const rowOf = async () => exportRows(await ev(cdp, '__lrc.buildExport(1)')).find((s) => stripTags(s) === l0text)

  // ---------- Case B：清空首字（链头）→ 落行级时间戳 ----------
  await ev(cdp, `__lrc.absWord(${J(l0)}, 0, null)`)
  await sleep(40)
  const afterB = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  assert(checks, 'BD.B 清空首字后回放 [null,' + w1 + ']', eq(afterB, [null, w1]), J(afterB))
  let row = await rowOf()
  assert(checks, 'BD.0 现状证据：清空首字后该行导出字符串', true, J(row))
  assert(checks, 'BD.B 首字标签落行级 <' + fmt3(lineTime) + '>', typeof row === 'string' && row.indexOf('<' + fmt3(lineTime) + '>') >= 0, J(row))
  assert(checks, 'BD.B 次字标签仍为 <' + fmt3(w1) + '>', typeof row === 'string' && row.indexOf('<' + fmt3(w1) + '>') >= 0, J(row))
  assert(checks, 'BD.B 行级标签仍在 [' + fmt3(lineTime) + ']', typeof row === 'string' && row.startsWith('[' + fmt3(lineTime) + ']'), J(row))

  // ---------- Case A：恢复首字、清空次字 → 继承前一个有效字 ----------
  await ev(cdp, `__lrc.absWord(${J(l0)}, 0, ${w0})`)
  await sleep(40)
  await ev(cdp, `__lrc.absWord(${J(l0)}, 1, null)`)
  await sleep(40)
  const afterA = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  assert(checks, 'BD.A 清空次字后回放 [' + w0 + ',null]', eq(afterA, [w0, null]), J(afterA))
  row = await rowOf()
  assert(checks, 'BD.A 次字标签继承前一有效字 <' + fmt3(w0) + '>', typeof row === 'string' && row.indexOf('<' + fmt3(w0) + '>') >= 0, J(row))
  assert(checks, 'BD.A 原次字时间不复活（无 <' + fmt3(w1) + '>）', typeof row === 'string' && row.indexOf('<' + fmt3(w1) + '>') < 0, J(row))

  // ---------- Case C：整行字级全清 + 有行级 → 每字落行级、仍带标签 ----------
  await ev(cdp, `__lrc.absWord(${J(l0)}, 0, null)`)
  await sleep(40)
  const afterC = await ev(cdp, `__lrc.wordTimes(${J(l0)})`)
  assert(checks, 'BD.C 整行字级全清回放 [null,null]', eq(afterC, [null, null]), J(afterC))
  row = await rowOf()
  const tags = typeof row === 'string' ? (row.match(/<[^>]+>/g) || []) : []
  assert(checks, 'BD.C 仍写 2 个字级标签（不退纯文本）', tags.length === 2, J(tags))
  assert(checks, 'BD.C 两字均落行级 <' + fmt3(lineTime) + '>', tags.length === 2 && tags.every((t) => t === '<' + fmt3(lineTime) + '>'), J(tags))

  // ---------- Case D：链头连行级也没有（撤销行级）→ 跳过该字标签、保留文本 ----------
  await ev(cdp, `__lrc.absWord(${J(l0)}, 1, ${w1})`)
  await sleep(40)
  const undone = await ev(cdp, `__lrc.undoLineStamp(${J(l0)})`)
  await sleep(60)
  assert(checks, 'BD.D 撤销行级成功', undone && undone.ok === true, J(undone))
  assert(checks, 'BD.D 行时间已空 []', eq(await ev(cdp, `__lrc.times(${J(l0)})`), []), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'BD.D 未进 clearedLineLines（撤销路径）', (await ev(cdp, `__lrc.state().replay.clearedLineLines.has(${J(l0)})`)) === false, 'cleared')
  row = await rowOf()
  assert(checks, 'BD.D 首字跳过标签：导出行不以 < 开头且保留文本', typeof row === 'string' && row.length > 0 && row[0] !== '<' && stripTags(row) === l0text, J(row))
  assert(checks, 'BD.D 次字标签仍在 <' + fmt3(w1) + '>', typeof row === 'string' && row.indexOf('<' + fmt3(w1) + '>') >= 0, J(row))
}
