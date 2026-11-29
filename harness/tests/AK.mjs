// harness/tests/AK.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

// AK. 改行级时间时字级跟随平移：新字级 = 原字级 + (新行级 − 原行级)
export default async function testAK(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)

  // setup：行 12120，字级 [12008, 13600]
  assert(checks, 'AK.setup 行时间 [12120]', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AK.setup 字级 [12008,13600]', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))

  // 行级 13 = 13000；offset = 13000 − 12120 = 880
  await ev(cdp, `__lrc.setLineTimeInput('13')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)

  assert(checks, 'AK.行级 = 13000', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [13000]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'AK.字级随行级平移 +880 → [12888,14480]', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12888, 14480]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))
}
