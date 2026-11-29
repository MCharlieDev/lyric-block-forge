// harness/tests/AA.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, dragBlock, readState } from '../lib/app.mjs'

// AA. 弹窗内「以后不再显示」：勾选+确认 → 关总开关并持久化；再拖不弹、立即落盘
export default async function testAA(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: true })')
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  assert(checks, 'AA.拖动 → 弹窗出现', (await ev(cdp, '__lrc.majorDialogOpen()')) === true)
  const checked = await ev(cdp, '__lrc.toggleMajorDontShow()')
  assert(checks, 'AA.勾选「以后不再显示」', checked === true, J(checked))
  await ev(cdp, '__lrc.clickMajorConfirm()')
  await sleep(120)
  const setting = await ev(cdp, '__lrc.settings().confirmMajorChange')
  const raw = await ev(cdp, '__lrc.storedSettingsRaw()')
  assert(checks, 'AA.确认后 settings.confirmMajorChange=false', setting === false, J(setting))
  assert(checks, 'AA.且已持久化到 localStorage', typeof raw === 'string' && raw.indexOf('"confirmMajorChange":false') >= 0, String(raw))

  // 再拖多选 → 无弹窗、pointerup 后立即一条 selection-offset
  const before2 = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  const dlgNow = await ev(cdp, '__lrc.majorDialogOpen()')
  const n2 = await ev(cdp, '__lrc.logLen()')
  const last2 = await ev(cdp, '__lrc.last()')
  assert(checks, 'AA.关开关后再拖 → 无弹窗', dlgNow === false, J(dlgNow))
  assert(checks, 'AA.关开关后再拖 → 立即落盘 +1', n2 === before2.n + 1, `${before2.n} -> ${n2}`)
  assert(checks, 'AA.且 kind=selection-offset', last2.kind === 'selection-offset', last2.kind)
}
