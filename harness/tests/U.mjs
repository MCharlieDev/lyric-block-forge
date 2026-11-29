// harness/tests/U.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { exportRows } from './_shared.mjs'

// U. 导出链反映编辑：demo 不再空 + 打轴反映 + 偏移反映（全部走 buildExportText）
export default async function testU(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids

  // U1: 默认 demo 的行时间全部来自回放（文档本身无行级时间戳）→ 导出必须带时间标签
  const text = await ev(cdp, '__lrc.buildExport(1)')
  const rows = exportRows(text)
  const lyric = rows.slice(1)
  assert(checks, 'U.demo 导出 4 行歌词', lyric.length === 4, J(rows))
  assert(checks, 'U.demo 每行都带 [mm:ss.xxx]（修复前为原文直出）', lyric.every((s) => /^\[\d{2}:\d{2}\.\d{3}\]/.test(s)), J(lyric))
  assert(checks, 'U.demo l0 = 回放值 00:12.120', lyric[0] && lyric[0].startsWith('[00:12.120]'), lyric[0])
  assert(checks, 'U.demo l1 = 回放值 00:16.670（全局+120 + 多选+50，nudge 已撤销）', lyric[1] && lyric[1].startsWith('[00:16.670]'), lyric[1])
  assert(checks, 'U.demo l2 = 回放值 00:21.370', lyric[2] && lyric[2].startsWith('[00:21.370]'), lyric[2])
  assert(checks, 'U.demo l3 = 回放值 00:25.920', lyric[3] && lyric[3].startsWith('[00:25.920]'), lyric[3])

  // U2: 打轴反映 —— 新增未打轴行先原文直出，stampLine 后必须带时间标签
  const u = await ev(cdp, `__lrc.addBlank('打轴反映')`)
  await sleep(60)
  const before = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  // 反向证据：未打轴行不被错误加上时间戳 —— 证明导出链修复无副作用，
  // 非仅正向的"打轴反映"。
  assert(checks, 'U.未打轴新行导出为原文（无时间标签）', before.some((s) => s.trim() === '打轴反映'), J(before))
  await ev(cdp, `__lrc.store.getState().stampLine(${J(u)}, 5000)`)
  await sleep(40)
  const after = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'U.打轴后导出带 [00:05.000]', after.some((s) => s.startsWith('[00:05.000]') && s.indexOf('打轴反映') >= 0), J(after))

  // U3: 偏移反映 —— moveLinesByOffset +1000 后导出值同步
  await ev(cdp, `__lrc.store.getState().moveLinesByOffset([${J(u)}], 1000)`)
  await sleep(40)
  const offsetText = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'U.偏移后导出 = 00:06.000', offsetText.some((s) => s.startsWith('[00:06.000]') && s.indexOf('打轴反映') >= 0), J(offsetText))
}
