// harness/tests/V.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, ev } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'
import { exportRows } from './_shared.mjs'

// V. 精度统一：两位（10）vs 三位（1），行级 / 字级同受控
export default async function testV(cdp, checks) {
  const three = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  const two = exportRows(await ev(cdp, '__lrc.buildExport(10)'))

  assert(checks, 'V.三位：4 行全为 .xxx', three.slice(1).length === 4 && three.slice(1).every((s) => /^\[\d{2}:\d{2}\.\d{3}\]/.test(s)), J(three))
  assert(checks, 'V.两位：4 行全为 .xx', two.slice(1).length === 4 && two.slice(1).every((s) => /^\[\d{2}:\d{2}\.\d{2}\]/.test(s)), J(two))
  assert(checks, 'V.三位 l0 = [00:12.120]', three[1] && three[1].startsWith('[00:12.120]'), three[1])
  assert(checks, 'V.两位 l0 = [00:12.12]', two[1] && two[1].startsWith('[00:12.12]'), two[1])
  assert(checks, 'V.三位 l1 = [00:16.670]', three[2] && three[2].startsWith('[00:16.670]'), three[2])
  assert(checks, 'V.两位 l1 = [00:16.67]', two[2] && two[2].startsWith('[00:16.67]'), two[2])
  // 字级同样受统一精度控制：首字 12008ms
  assert(checks, 'V.字级三位 <00:12.008>', three[1] && three[1].indexOf('<00:12.008>') >= 0, three[1])
  assert(checks, 'V.字级两位 <00:12.01>', two[1] && two[1].indexOf('<00:12.01>') >= 0, two[1])
}
