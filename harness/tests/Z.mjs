// harness/tests/Z.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, dragBlock, keyPress, readState } from '../lib/app.mjs'

// Z. 取消路径：取消按钮 / Esc 均不落盘、块弹回原位
export default async function testZ(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids
  const ppms = await ev(cdp, '__lrc.ppms()')
  const dx = Math.round(900 * ppms)
  await ev(cdp, '__lrc.updateSettings({ confirmMajorChange: true })')

  // Z1: 点「取消」
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const before = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  const dlgOpen = await ev(cdp, '__lrc.majorDialogOpen()')
  const stHeld = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'Z1.拖动 → 弹窗出现', dlgOpen === true, J(dlgOpen))
  assert(checks, 'Z1.弹窗中块仍保留临时 transform', typeof stHeld.transform === 'string' && stHeld.transform.indexOf('translate3d') === 0, J(stHeld))
  const okBtn = await ev(cdp, '__lrc.clickMajorCancel()')
  await sleep(80)
  const dlgClosed = await ev(cdp, '__lrc.majorDialogOpen()')
  const after = await readState(cdp, ids)
  const stAfter = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'Z1.点取消成功', okBtn === true, J(okBtn))
  assert(checks, 'Z1.取消后弹窗关闭', dlgClosed === false, J(dlgClosed))
  assert(checks, 'Z1.取消不落盘（日志不变）', after.n === before.n, `${before.n} -> ${after.n}`)
  assert(checks, 'Z1.取消不落盘（行起点不变）', eq(after.times.l0, before.times.l0) && eq(after.times.l1, before.times.l1), `${J(after.times.l0)} ${J(after.times.l1)}`)
  assert(checks, 'Z1.取消 → 块弹回（transform 清空）', stAfter.transform === '', J(stAfter))
  assert(checks, 'Z1.取消 → 层级/光标清理', stAfter.zIndex === '' && stAfter.cursor === '', J(stAfter))

  // Z2: Esc 取消
  const selKeep = await ev(cdp, '__lrc.sel()')
  assert(checks, 'Z2.setup 选区保持 [l0,l1]', eq(selKeep.lineIds, [l0, l1]), J(selKeep))
  const before2 = await readState(cdp, ids)
  await dragBlock(cdp, l0, dx)
  assert(checks, 'Z2.拖动 → 弹窗出现', (await ev(cdp, '__lrc.majorDialogOpen()')) === true)
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Escape', 'Escape', 27)
  await sleep(80)
  const dlgClosed2 = await ev(cdp, '__lrc.majorDialogOpen()')
  const after2 = await readState(cdp, ids)
  const stAfter2 = await ev(cdp, `__lrc.style(${J(l0)})`)
  assert(checks, 'Z2.Esc → 弹窗关闭', dlgClosed2 === false, J(dlgClosed2))
  assert(checks, 'Z2.Esc → 日志不变', after2.n === before2.n, `${before2.n} -> ${after2.n}`)
  assert(checks, 'Z2.Esc → 行起点不变', eq(after2.times.l0, before2.times.l0), `${J(before2.times.l0)} -> ${J(after2.times.l0)}`)
  assert(checks, 'Z2.Esc → 块弹回', stAfter2.transform === '', J(stAfter2))
}
