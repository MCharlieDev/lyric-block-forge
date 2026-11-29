// harness/tests/BF.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B3），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { confirmTexts, exportRows, openLineSheet, setPrimaryText, stripTags } from './_shared.mjs'

/* -------- BF：保存前确认（清行级 / 改正文 / 双后果聚合成一个框 / 无字级不弹） -------- */
export default async function testBF(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [l0, l1] = ids

  // a. 清行级 → 保存：弹确认；取消 → 数据一概不变；再保存 → 确认 → 落盘
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  const n0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  assert(checks, 'BF.a 清行级保存 → 弹确认框', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  assert(checks, 'BF.a 弹确认时零落盘', (await ev(cdp, '__lrc.logLen()')) === n0, `${n0}`)

  // 任务书原文写「点取消 → confirmOpen 仍为真」，与清单「取消即 setConfirmOpen(false)」冲突；
  // 按取消语义断言：确认框关闭、行编辑弹窗仍在、数据未变，可再次点保存重新弹框。
  await ev(cdp, '__lrc.clickConfirmCancel()')
  await sleep(60)
  assert(checks, 'BF.a 取消后确认框关闭', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(checks, 'BF.a 取消后行编辑弹窗仍在', (await ev(cdp, '__lrc.dialogOpen()')) === true, 'dialog')
  assert(checks, 'BF.a 取消后零落盘', (await ev(cdp, '__lrc.logLen()')) === n0, `${n0}`)
  assert(checks, 'BF.a 取消后行级仍 [12120]', eq(await ev(cdp, `__lrc.times(${J(l0)})`), [12120]), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'BF.a 取消后字级仍 [12008,13600]', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))

  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  assert(checks, 'BF.a 再点保存仍弹确认', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)
  assert(checks, 'BF.a 确认后日志 +1', (await ev(cdp, '__lrc.logLen()')) === n0 + 1, `${n0}`)
  assert(checks, 'BF.a 行级已清空 []', eq(await ev(cdp, `__lrc.times(${J(l0)})`), []), J(await ev(cdp, `__lrc.times(${J(l0)})`)))
  assert(checks, 'BF.a 字级时间全 null', eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [null, null]), J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)))
  await openLineSheet(cdp, 0)
  assert(checks, 'BF.a 切分槽位保留（2 个字级输入框）', (await ev(cdp, '__lrc.wordInputCount()')) === 2, String(await ev(cdp, '__lrc.wordInputCount()')))
  await ev(cdp, '__lrc.closeDialog()')

  // a 的清空已落盘（字级全 null），b/c 需要「有字级时间」的前置：
  // 撤销一步复原行级与字级，避免用例之间互相污染（确认判据是 words.some(initialMs !== null)）
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(60)
  assert(
    checks,
    'BF.b 前置：撤销 a 的清空后字级复原 [12008,13600]',
    eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]),
    J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)),
  )

  // b. 改正文 → 输入瞬间即弹文本确认；取消 → 输入框回原文、零落盘、字级不变
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  const nB = await ev(cdp, '__lrc.logLen()')
  const textB0 = await ev(cdp, '__lrc.primaryTextValue()')
  const textB = '夜色渐深 风穿过长街（改）'
  await setPrimaryText(cdp, textB)
  await sleep(60)
  assert(checks, 'BF.b 输入瞬间即弹文本确认', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  assert(
    checks,
    'BF.b 确认弹出时输入框仍是原文（确认前不写入）',
    (await ev(cdp, '__lrc.primaryTextValue()')) === textB0,
    J(await ev(cdp, '__lrc.primaryTextValue()')),
  )
  const itemsB = await confirmTexts(cdp)
  assert(checks, 'BF.b 单后果只一条文案', itemsB.length === 1, J(itemsB))
  assert(checks, 'BF.b 文案为「修改正文」', itemsB.length === 1 && itemsB[0].indexOf('修改正文') >= 0, J(itemsB))

  await ev(cdp, '__lrc.clickConfirmCancel()')
  await sleep(60)
  assert(checks, 'BF.b 取消后确认框关闭', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(
    checks,
    'BF.b 取消后输入框回到原文',
    (await ev(cdp, '__lrc.primaryTextValue()')) === textB0,
    J(await ev(cdp, '__lrc.primaryTextValue()')),
  )
  assert(checks, 'BF.b 取消后零落盘', (await ev(cdp, '__lrc.logLen()')) === nB, `${nB}`)
  assert(
    checks,
    'BF.b 取消后字级不变 [12008,13600]',
    eq(await ev(cdp, `__lrc.wordTimes(${J(l0)})`), [12008, 13600]),
    J(await ev(cdp, `__lrc.wordTimes(${J(l0)})`)),
  )

  // c. 改正文 → 确认 → 文本生效；本会话再改不再弹（连续两次输入，第二次直接生效）
  const textC1 = '夜色渐深 风穿过长街（改一）'
  await setPrimaryText(cdp, textC1)
  await sleep(60)
  assert(checks, 'BF.c 再次输入重新弹确认', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  await ev(cdp, '__lrc.clickConfirmOk()')
  await sleep(60)
  assert(checks, 'BF.c 确认后确认框关闭', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(
    checks,
    'BF.c 确认后正文生效',
    (await ev(cdp, '__lrc.primaryTextValue()')) === textC1,
    J(await ev(cdp, '__lrc.primaryTextValue()')),
  )
  const textC2 = '夜色渐深 风穿过长街（改二）'
  await setPrimaryText(cdp, textC2)
  await sleep(60)
  assert(checks, 'BF.c 本会话第二次改正文不再弹', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(
    checks,
    'BF.c 第二次输入直接生效',
    (await ev(cdp, '__lrc.primaryTextValue()')) === textC2,
    J(await ev(cdp, '__lrc.primaryTextValue()')),
  )
  assert(checks, 'BF.c 未保存 → 零落盘', (await ev(cdp, '__lrc.logLen()')) === nB, `${nB}`)
  await ev(cdp, '__lrc.closeDialog()')

  // d. 改正文但该行无字级时间（l1）→ 输入不弹，保存直接落盘
  await clickBlock(cdp, l1)
  await openLineSheet(cdp, 1)
  const nD = await ev(cdp, '__lrc.logLen()')
  const textD = '我把名字写在车窗上（改）'
  await setPrimaryText(cdp, textD)
  await sleep(60)
  assert(checks, 'BF.d 无字级时间 → 输入不弹', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(
    checks,
    'BF.d 文本直接生效',
    (await ev(cdp, '__lrc.primaryTextValue()')) === textD,
    J(await ev(cdp, '__lrc.primaryTextValue()')),
  )
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  assert(checks, 'BF.d 保存不弹确认', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  assert(checks, 'BF.d 直接落盘 +1', (await ev(cdp, '__lrc.logLen()')) === nD + 1, `${nD}`)
  const rowsD = exportRows(await ev(cdp, '__lrc.buildExport(1)'))
  assert(checks, 'BF.d 正文已更新', rowsD.some((s) => stripTags(s) === textD), J(rowsD))

  // e. 有切分草案 + 清行级 → 保存：行级确认文案追加「切分草案将无法落盘」
  await clickBlock(cdp, l0)
  await openLineSheet(cdp, 0)
  assert(checks, 'BF.e 切分入口可点（有锚点）', (await ev(cdp, '__lrc.clickCutEntry()')) === true, 'cut')
  await sleep(60)
  assert(checks, 'BF.e 切分弹窗已开', (await ev(cdp, '__lrc.cutDialogOpen()')) === true, 'cut')
  await ev(cdp, '__lrc.clickFirstSeam()')
  await sleep(30)
  await ev(cdp, '__lrc.clickCutOk()')
  await sleep(60)
  assert(
    checks,
    'BF.e 草案已生成（2 块）',
    (await ev(cdp, '__lrc.cutDraftRows()')) === 2,
    String(await ev(cdp, '__lrc.cutDraftRows()')),
  )
  await ev(cdp, `__lrc.setLineTimeInput('')`)
  await sleep(30)
  const nE = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.clickDialogSave()')
  await sleep(60)
  assert(checks, 'BF.e 清行级保存 → 弹行级确认', (await ev(cdp, '__lrc.confirmOpen()')) === true, 'confirm')
  assert(checks, 'BF.e 弹确认时零落盘', (await ev(cdp, '__lrc.logLen()')) === nE, `${nE}`)
  const itemsE = await confirmTexts(cdp)
  assert(
    checks,
    'BF.e 文案含「清空行级」',
    itemsE.some((s) => s.indexOf('清空行级') >= 0),
    J(itemsE),
  )
  assert(
    checks,
    'BF.e 文案含「切分草案…无法落盘」缺口说明',
    itemsE.some((s) => s.indexOf('切分草案') >= 0 && s.indexOf('无法落盘') >= 0),
    J(itemsE),
  )
  await ev(cdp, '__lrc.clickConfirmCancel()')
  await sleep(60)
  assert(checks, 'BF.e 取消后确认框关闭', (await ev(cdp, '__lrc.confirmOpen()')) === false, 'confirm')
  await ev(cdp, '__lrc.closeDialog()')
}
