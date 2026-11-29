// harness/tests/BH.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B3），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock, pressTab } from '../lib/app.mjs'
import { openLineSheet } from './_shared.mjs'

/* ---------------- BH：全局 Tab 焦点循环（useDialogFocusTrap） ---------------- */
export default async function testBH(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0] = ids
  // 前置：确保「清空行级时间」为弹窗形态（组间不重置 settings）
  await ev(cdp, '__lrc.updateSettings({ confirmClearLineTime: true })')

  // a. 行编辑弹窗：连按 Tab（可聚焦数 + 2）始终留在同一 dialog
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  const countA = await ev(cdp, '__lrc.topDialogFocusableCount()')
  assert(checks, 'BH.a 行操作弹窗可聚焦元素 > 0', typeof countA === 'number' && countA > 0, J(countA))
  let escapeA = ''
  for (let i = 0; i < countA + 2; i++) {
    await pressTab(cdp, false)
    const info = await ev(cdp, '__lrc.activeInfo()')
    if (!info.inside || info.dialogLabel !== '行操作') {
      escapeA = `step ${i + 1}: ${J(info)}`
      break
    }
  }
  assert(checks, 'BH.a 连按 Tab 焦点始终在行操作弹窗内', escapeA === '', escapeA || `${countA + 2} 步`)

  // b. 首尾回环：末 → Tab → 首；首 → Shift+Tab → 末
  const edgesB = await ev(cdp, '__lrc.dialogEdgeSignatures()')
  await ev(cdp, `__lrc.focusDialogEdge('last')`)
  await pressTab(cdp, false)
  const wrapB = await ev(cdp, '__lrc.activeSignature()')
  assert(checks, 'BH.b 末元素 Tab 回到首元素', wrapB === edgesB.first, J({ wrapB, first: edgesB.first }))
  await ev(cdp, `__lrc.focusDialogEdge('first')`)
  await pressTab(cdp, true)
  const backB = await ev(cdp, '__lrc.activeSignature()')
  assert(checks, 'BH.b 首元素 Shift+Tab 回到末元素', backB === edgesB.last, J({ backB, last: edgesB.last }))
  await ev(cdp, '__lrc.closeDialog()')
  await sleep(60)

  // c. TextImportDialog：textarea 参与回环（本轮缺陷锁）
  // 顶栏已改为纯图标 + 二级下拉，入口按 data-* 契约点两次
  const openedC = await ev(
    cdp,
    `(function(){var b=document.querySelector('[data-topbar-import]');if(b===null)return false;b.click();return true})()`,
  )
  await sleep(80)
  const menuC = await ev(
    cdp,
    `(function(){var b=document.querySelector('[data-import-manual]');if(b===null)return false;b.click();return true})()`,
  )
  await sleep(80)
  const openC = await ev(cdp, `!!document.querySelector('[role="dialog"][aria-label="手动输入歌词"]')`)
  assert(
    checks,
    'BH.c 手动输入弹窗已打开',
    openedC === true && menuC === true && openC === true,
    J({ openedC, menuC, openC }),
  )
  const beforeC = await ev(cdp, '__lrc.activeInfo()')
  assert(checks, 'BH.c 打开时焦点在 textarea', beforeC.tag === 'textarea', J(beforeC))
  await pressTab(cdp, true)
  const afterC = await ev(cdp, '__lrc.activeInfo()')
  assert(
    checks,
    'BH.c textarea 上 Shift+Tab 不逃出弹窗',
    afterC.inside === true && afterC.dialogLabel === '手动输入歌词',
    J(afterC),
  )
  const edgesC = await ev(cdp, '__lrc.dialogEdgeSignatures()')
  await ev(cdp, `__lrc.focusDialogEdge('last')`)
  await pressTab(cdp, false)
  const wrapC = await ev(cdp, '__lrc.activeSignature()')
  assert(
    checks,
    'BH.c 末元素 Tab 回到 textarea（textarea 参与回环）',
    wrapC === edgesC.first && typeof edgesC.first === 'string' && edgesC.first.indexOf('textarea') === 0,
    J({ wrapC, first: edgesC.first }),
  )
  await ev(cdp, `__lrc.clickTopDialogButton('取消')`)
  await sleep(60)
  assert(checks, 'BH.c 取消后手动输入弹窗关闭', (await ev(cdp, `!document.querySelector('[role="dialog"][aria-label="手动输入歌词"]')`)) === true, 'closed')

  // d. 双开「行编辑 + 切分字块」：Tab 只在切分弹窗内
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  assert(checks, 'BH.d 切分入口可点', (await ev(cdp, '__lrc.clickCutEntry()')) === true, 'cut')
  await sleep(80)
  const countD = await ev(cdp, '__lrc.topDialogFocusableCount()')
  let escapeD = ''
  for (let i = 0; i < countD + 2; i++) {
    await pressTab(cdp, false)
    const info = await ev(cdp, '__lrc.activeInfo()')
    if (!info.inside || info.dialogLabel !== '切分字块') {
      escapeD = `step ${i + 1}: ${J(info)}`
      break
    }
  }
  assert(
    checks,
    'BH.d 双开时 Tab 只在切分弹窗内循环',
    countD > 0 && escapeD === '',
    escapeD || `${countD} 个可聚焦元素`,
  )
  await ev(cdp, `__lrc.clickTopDialogButton('取消')`)
  await sleep(60)
  await ev(cdp, '__lrc.closeDialog()')
  await sleep(60)

  // e. 双开「行编辑 + 保存前确认」：Tab 只在确认框内
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(80)
  assert(checks, 'BH.e 保存前确认框已开', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  const countE = await ev(cdp, '__lrc.topDialogFocusableCount()')
  let escapeE = ''
  for (let i = 0; i < countE + 2; i++) {
    await pressTab(cdp, false)
    const info = await ev(cdp, '__lrc.activeInfo()')
    if (!info.inConfirm) {
      escapeE = `step ${i + 1}: ${J(info)}`
      break
    }
  }
  assert(
    checks,
    'BH.e 双开时 Tab 只在确认框内循环',
    countE > 0 && escapeE === '',
    escapeE || `${countE} 个可聚焦元素`,
  )
  await ev(cdp, '__lrc.clickConfirmCancel()')
  await sleep(60)
  await ev(cdp, '__lrc.closeDialog()')
  await ev(cdp, '__lrc.updateSettings({ confirmClearLineTime: true })')
}
