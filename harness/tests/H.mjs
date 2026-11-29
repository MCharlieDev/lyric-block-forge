// harness/tests/H.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'

export default async function testH(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  await clickBlock(cdp, l0)
  const s1 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'H.点击 l0 → [l0]', eq(s1.lineIds, [l0]) && s1.activeLineId === l0, J(s1))
  await clickBlock(cdp, l1, MOD.ctrl)
  const s2 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'H.Ctrl 加选 l1 → [l0,l1]', eq(s2.lineIds, [l0, l1]) && s2.activeLineId === l1, J(s2))
  await clickBlock(cdp, l1, MOD.ctrl)
  const s3 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'H.Ctrl 再点 l1 → 减选 [l0]', eq(s3.lineIds, [l0]), J(s3))
}
