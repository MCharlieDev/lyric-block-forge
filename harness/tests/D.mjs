// harness/tests/D.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, ev } from '../lib/cdp.mjs'
import { assert, clickBlock, dragBlock } from '../lib/app.mjs'

export default async function testD(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  // 关确认框：本用例验「松手即清理命令式样式」，需走拖动即落盘的旧路径
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: false })')
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  await dragBlock(cdp, l0, dx)
  const s0 = await ev(cdp, `__lrc.style(${J(l0)})`)
  const s1 = await ev(cdp, `__lrc.style(${J(l1)})`)
  const clean = (s) => s.transform === '' && s.zIndex === '' && s.cursor === ''
  assert(checks, 'D.l0 松手后命令式样式清理', clean(s0), J(s0))
  assert(checks, 'D.l1 松手后命令式样式清理', clean(s1), J(s1))
}
