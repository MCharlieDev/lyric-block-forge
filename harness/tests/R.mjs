// harness/tests/R.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, keyPress } from '../lib/app.mjs'

// R. 输入框优先：真实 ⋮ 弹窗聚焦输入框 / 注入 textarea，Delete 均不生效
export default async function testR(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids

  // R1: 真实弹窗路径
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const btnCount = await ev(cdp, '__lrc.openSheet(0)')
  await sleep(200)
  const dlg = await ev(cdp, '__lrc.dialogOpen()')
  assert(checks, 'R.点击 ⋮ → 弹出 role=dialog', dlg === true, `panelButtons=${J(btnCount)} dialogOpen=${J(dlg)}`)
  const focused = await ev(cdp, '__lrc.focusDialogField()')
  assert(checks, 'R.聚焦弹窗文本输入框', focused === true, J(focused))
  const v0 = await ev(cdp, '__lrc.visibleIds()')
  const n0 = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  await keyPress(cdp, 'Backspace', 'Backspace', 8)
  const n1 = await ev(cdp, '__lrc.logLen()')
  const v1 = await ev(cdp, '__lrc.visibleIds()')
  const selR = await ev(cdp, '__lrc.sel()')
  assert(checks, 'R.弹窗内 Delete/Backspace → 零日志', n1 === n0, `${n0} -> ${n1}`)
  assert(checks, 'R.弹窗内 → 无行被删', eq(v1, v0), `${J(v0)} -> ${J(v1)}`)
  assert(checks, 'R.弹窗内 → 选区不变', eq(selR.lineIds, [l0, l1]), J(selR))
  await ev(cdp, '__lrc.closeDialog()')
  await sleep(150)
  const closed = await ev(cdp, '__lrc.dialogOpen()')
  assert(checks, 'R.关闭弹窗', closed === false, J(closed))

  // R2: 注入聚焦 textarea（无弹窗）隔离验证「输入控件优先」
  await ev(cdp, '__lrc.clearSel()')
  await clickBlock(cdp, l0)
  await clickBlock(cdp, l1, MOD.ctrl)
  const probeOk = await ev(cdp, '__lrc.injectProbe()')
  assert(checks, 'R.注入聚焦 textarea（无弹窗）', probeOk === true, `active=${J(await ev(cdp, '__lrc.activeTag()'))}`)
  const p0 = await ev(cdp, '__lrc.logLen()')
  const pv0 = await ev(cdp, '__lrc.visibleIds()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  const p1 = await ev(cdp, '__lrc.logLen()')
  const pv1 = await ev(cdp, '__lrc.visibleIds()')
  const selP = await ev(cdp, '__lrc.sel()')
  assert(checks, 'R.textarea 聚焦 Delete → 零日志', p1 === p0, `${p0} -> ${p1}`)
  assert(checks, 'R.textarea 聚焦 → 无行被删、选区不变', eq(pv1, pv0) && eq(selP.lineIds, [l0, l1]), `${J(pv1)} ${J(selP)}`)
  await ev(cdp, '__lrc.dropProbe()')
}
