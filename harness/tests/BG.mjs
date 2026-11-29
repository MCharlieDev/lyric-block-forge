// harness/tests/BG.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B3），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

/* ---------------- BG：弹窗内勾选「以后用 toast 提示」 ---------------- */
export default async function testBG(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  // 前置：确保初始为「弹窗」形态（组间不重置 settings，只在本组内自查）
  await ev(cdp, '__lrc.updateSettings({ confirmClearLineTime: true })')

  // a. 清行级 → 保存 → 弹确认 → 勾选 → 确认 → 设置落为 false，本次保存照常执行
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  await ev(cdp, '__lrc.clickConfirmDontAsk()')
  await sleep(30)
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)
  const afterA = await ev(cdp, '__lrc.settings().confirmClearLineTime')
  assert(checks, 'BG.a 勾选确认后 confirmClearLineTime = false', afterA === false, J(afterA))

  // b. 撤销复原出「可再次触发后果」的前置；再清行级 → 保存：不弹窗、只 toast
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(60)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  const noConfirm = await ev(cdp, '__lrc.confirmOpen()')
  const toast = await ev(cdp, '__lrc.toastText()')
  assert(
    checks,
    'BG.b 降级后不再弹窗，toast 含「已清空行级时间」',
    noConfirm === false && typeof toast === 'string' && toast.indexOf('已清空行级时间') >= 0,
    J({ noConfirm, toast }),
  )

  // c. 复位，供后续组使用（组间不重置 settings）
  await ev(cdp, '__lrc.updateSettings({ confirmClearLineTime: true })')
  const afterC = await ev(cdp, '__lrc.settings().confirmClearLineTime')
  assert(checks, 'BG.c 复位后 confirmClearLineTime = true', afterC === true, J(afterC))
}
