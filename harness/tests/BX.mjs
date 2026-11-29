// harness/tests/BX.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B7），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, keyPress, mouse } from '../lib/app.mjs'

// BX. 歌词列表行首多选框 + 表头全选（桌面 / 移动共用同一组件）
export default async function testBX(cdp, checks) {
  const ids = await ev(cdp, '__lrc.ids()')
  const [v0, v1, v2, v3] = ids
  const DESKTOP = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }
  const NARROW = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }

  // BX.a 初始三字段空、表头 unchecked / 非 indeterminate
  const selA = await ev(cdp, '__lrc.sel()')
  const headA = await ev(cdp, '__lrc.selectAllState()')
  assert(
    checks,
    'BX.a 初始三字段空、表头 unchecked / 非 indeterminate',
    selA.lineIds.length === 0 && selA.activeLineId === null && selA.anchorLineId === null &&
      headA !== null && headA.checked === false && headA.indeterminate === false,
    J({ selA, headA }),
  )

  // BX.b 光标在 v0（lineIds 空）：点第 2 行 checkbox 只新增 v1，active/anchor 仍是 v0
  await ev(cdp, `__lrc.store.getState().setCursorOnly(${J(v0)})`)
  await sleep(30)
  await ev(cdp, `__lrc.clickLineCheckbox(${J(v1)})`)
  await sleep(30)
  const selB = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BX.b 勾第 2 行 → lineIds=[v1]、active/anchor 仍 v0',
    eq(selB.lineIds, [v1]) && selB.activeLineId === v0 && selB.anchorLineId === v0,
    J(selB),
  )

  // BX.c 再勾第 4 行 → [v1,v3]、active 仍 v0、表头 indeterminate
  await ev(cdp, `__lrc.clickLineCheckbox(${J(v3)})`)
  await sleep(30)
  const selC = await ev(cdp, '__lrc.sel()')
  const headC = await ev(cdp, '__lrc.selectAllState()')
  assert(
    checks,
    'BX.c 再勾第 4 行 → [v1,v3]、active 仍 v0、表头 indeterminate',
    eq(selC.lineIds, [v1, v3]) && selC.activeLineId === v0 &&
      headC.checked === false && headC.indeterminate === true,
    J({ selC, headC }),
  )

  // BX.d 点表头 → lineIds 与可见行逐项相等、表头 checked、active 保留
  await ev(cdp, '__lrc.clickSelectAll()')
  await sleep(40)
  const selD = await ev(cdp, '__lrc.sel()')
  const headD = await ev(cdp, '__lrc.selectAllState()')
  const visD = await ev(cdp, '__lrc.visibleIds()')
  assert(
    checks,
    'BX.d 点表头 → lineIds=可见行、checked=true、active 保留',
    eq(selD.lineIds, visD) && selD.activeLineId === v0 && headD.checked === true && headD.indeterminate === false,
    J({ selD, headD, visD }),
  )

  // BX.e 再点表头 → 三字段全空、表头回 unchecked
  await ev(cdp, '__lrc.clickSelectAll()')
  await sleep(40)
  const selE = await ev(cdp, '__lrc.sel()')
  const headE = await ev(cdp, '__lrc.selectAllState()')
  assert(
    checks,
    'BX.e 再点表头 → 三字段全空、回 unchecked',
    selE.lineIds.length === 0 && selE.activeLineId === null && selE.anchorLineId === null &&
      headE.checked === false && headE.indeterminate === false,
    J({ selE, headE }),
  )

  // BX.f active=null（上一步已清空）时勾一行 → active/anchor 落到该行
  await ev(cdp, `__lrc.clickLineCheckbox(${J(v2)})`)
  await sleep(30)
  const selF = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BX.f active=null 时勾一行 → active/anchor 落到该行',
    eq(selF.lineIds, [v2]) && selF.activeLineId === v2 && selF.anchorLineId === v2,
    J(selF),
  )

  // BX.g 勾 2 行 + Delete → 一条 remove-line（scope 2 行），一次撤销复原
  await ev(cdp, '__lrc.clearSel()')
  await sleep(20)
  await ev(cdp, `__lrc.clickLineCheckbox(${J(v0)})`)
  await ev(cdp, `__lrc.clickLineCheckbox(${J(v1)})`)
  await sleep(30)
  const nG0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  await sleep(60)
  const nG1 = await ev(cdp, '__lrc.logLen()')
  const lastG = await ev(cdp, '__lrc.last()')
  const visG = await ev(cdp, '__lrc.visibleIds()')
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(60)
  const visG2 = await ev(cdp, '__lrc.visibleIds()')
  assert(
    checks,
    'BX.g 勾 2 行 + Delete → 1 条 remove-line / scope 2 行 / 一次撤销复原',
    nG1 === nG0 + 1 && lastG !== null && lastG.kind === 'remove-line' &&
      eq(lastG.scope.lineIds.slice().sort(), [v0, v1].sort()) &&
      !visG.includes(v0) && !visG.includes(v1) && visG2.includes(v0) && visG2.includes(v1),
    `${nG0}->${nG1} ${J(lastG)} 删除后=${J(visG)} 撤销后=${J(visG2)}`,
  )

  // BX.h 全选 + Delete → 一条 remove-line 删 N 行，一次撤销全复原
  const visH = await ev(cdp, '__lrc.visibleIds()')
  await ev(cdp, '__lrc.clearSel()')
  await ev(cdp, '__lrc.clickSelectAll()')
  await sleep(40)
  const nH0 = await ev(cdp, '__lrc.logLen()')
  await ev(cdp, '__lrc.blur()')
  await keyPress(cdp, 'Delete', 'Delete', 46)
  await sleep(80)
  const nH1 = await ev(cdp, '__lrc.logLen()')
  const lastH = await ev(cdp, '__lrc.last()')
  const visHAfter = await ev(cdp, '__lrc.visibleIds()')
  await ev(cdp, '__lrc.store.getState().undoLastAction()')
  await sleep(80)
  const visHUndo = await ev(cdp, '__lrc.visibleIds()')
  assert(
    checks,
    'BX.h 全选 + Delete → 1 条 remove-line 删 N 行、一次撤销全复原',
    nH1 === nH0 + 1 && lastH !== null && lastH.kind === 'remove-line' &&
      eq(lastH.scope.lineIds.slice().sort(), visH.slice().sort()) &&
      visHAfter.length === 0 && eq(visHUndo.slice().sort(), visH.slice().sort()),
    `${nH0}->${nH1} scope=${J(lastH && lastH.scope.lineIds)} 删除后=${J(visHAfter)} 撤销后=${J(visHUndo)}`,
  )

  // BX.i 窄屏 375：checkbox 热区 ≥24×24、行高与桌面一致、文本不溢出
  // 行高取无字级 chip 的行（v1）：带 chip 的行在窄屏会换行，高度本来就会变，不能当基准
  const h0 = await ev(cdp, `__lrc.lineRowRect(${J(v1)}).height`)
  await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
  await sleep(320)
  const h1 = await ev(cdp, `__lrc.lineRowRect(${J(v1)}).height`)
  const boxI = await ev(cdp, `__lrc.lineCheckboxRect(${J(v1)})`)
  const mI0 = await ev(cdp, `__lrc.rowTextMetrics(${J(v0)})`)
  const mI3 = await ev(cdp, `__lrc.rowTextMetrics(${J(v3)})`)
  assert(
    checks,
    'BX.i 窄屏 375：热区 ≥24×24、行高不变、文本 scrollWidth ≤ clientWidth+1',
    boxI !== null && boxI.width >= 24 && boxI.height >= 24 &&
      Math.abs(h1 - h0) < 0.01 &&
      mI0 !== null && mI0.scrollWidth <= mI0.clientWidth + 1 &&
      mI3 !== null && mI3.scrollWidth <= mI3.clientWidth + 1,
    J({ h0, h1, boxI, mI0, mI3 }),
  )
  await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
  await sleep(320)

  // BX.j 点 checkbox 后焦点停在 checkbox、wordCursor 不被改写
  await ev(cdp, `__lrc.store.getState().setCursorOnly(${J(v0)})`)
  await sleep(30)
  const wcJ0 = await ev(cdp, '__lrc.store.getState().wordCursor')
  const boxJ = await ev(cdp, `__lrc.lineCheckboxRect(${J(v2)})`)
  const jx = Math.round(boxJ.left + boxJ.width / 2)
  const jy = Math.round(boxJ.top + boxJ.height / 2)
  await mouse(cdp, 'mousePressed', jx, jy, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseReleased', jx, jy, { buttons: 0 })
  await sleep(80)
  const focusedJ = await ev(cdp, `__lrc.focusIsLineCheckbox(${J(v2)})`)
  const wcJ1 = await ev(cdp, '__lrc.store.getState().wordCursor')
  const selJ = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BX.j 点 checkbox 后焦点停在 checkbox、wordCursor 未改',
    focusedJ === true && eq(wcJ0, wcJ1) && selJ.lineIds.includes(v2),
    J({ focusedJ, wcJ0, wcJ1, selJ }),
  )

  // BX.k 结构锁：每个 li 恰好 1 个 role=button
  const roleCounts = await ev(
    cdp,
    `(${J(ids)}).map(function (id) { return __lrc.roleButtonCount(id) })`,
  )
  assert(
    checks,
    'BX.k 每个 li 恰好 1 个 [role=button]',
    roleCounts.every((count) => count === 1),
    J(roleCounts),
  )

  // BX.l 列表滚到底后全选框仍在原位、且命中测试通过（不在滚动容器内、未被盖住）
  for (let index = 0; index < 20; index += 1) {
    await ev(cdp, `__lrc.addBlank('铺满${index}')`)
  }
  await sleep(260)
  const info0 = await ev(cdp, '__lrc.panelScrollInfo()')
  const boxL0 = await ev(cdp, '__lrc.selectAllRect()')
  await ev(cdp, '__lrc.setPanelScrollTop(1000000)')
  await sleep(140)
  const info1 = await ev(cdp, '__lrc.panelScrollInfo()')
  const boxL1 = await ev(cdp, '__lrc.selectAllRect()')
  const hitL = await ev(cdp, '__lrc.selectAllHitTest()')
  assert(
    checks,
    'BX.l 滚到底后全选框 top 不变（±1）、中心 elementFromPoint 命中自身',
    info0 !== null && info1 !== null && info0.maxTop > 20 &&
      Math.abs(info1.scrollTop - info0.maxTop) <= 1 &&
      boxL0 !== null && boxL1 !== null && Math.abs(boxL1.top - boxL0.top) <= 1 && hitL === true,
    J({ info0, info1, boxL0, boxL1, hitL }),
  )
  await ev(cdp, '__lrc.setPanelScrollTop(0)')
  await sleep(80)

  // BX.m 窄屏 375：标题行不溢出、标题与全选框不重叠
  await cdp.send('Emulation.setDeviceMetricsOverride', NARROW)
  await sleep(320)
  const headM = await ev(cdp, '__lrc.panelHeaderMetrics()')
  assert(
    checks,
    'BX.m 窄屏 375 标题行不溢出、标题与全选框不重叠',
    headM !== null && headM.scrollWidth <= headM.clientWidth + 1 &&
      headM.title !== null && headM.overlap === false,
    J(headM),
  )
  await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP)
  await sleep(320)

  // BX.n 行首间距归零：label 右边到序号左边 ≤1px、序号宽 17.5~18.5px
  // 取样行与 BX.i 一致（v1），避免与行高基准口径冲突
  const leadN = await ev(cdp, `__lrc.rowLeadMetrics(${J(v1)})`)
  assert(
    checks,
    'BX.n 行首 label 与序号间距 ≤1px、序号宽 17.5~18.5px',
    leadN !== null && leadN.indexLeft - leadN.labelRight <= 1 && leadN.indexLeft - leadN.labelRight >= -1 &&
      leadN.indexWidth >= 17.5 && leadN.indexWidth <= 18.5,
    J(leadN),
  )

  // BX.o 行首多选框 / 序号 / 时间戳 / 歌词主文本四者垂直中线对齐（同一行；取样行同 BX.n）
  const alignO = await ev(cdp, `__lrc.rowLeadAlignMetrics(${J(v1)})`)
  const centersO =
    alignO === null
      ? []
      : [alignO.checkboxCenterY, alignO.indexCenterY, alignO.timeCenterY, alignO.lyricCenterY]
  const spreadO = centersO.length === 4 ? Math.max(...centersO) - Math.min(...centersO) : Number.NaN
  assert(
    checks,
    'BX.o 行首多选框 / 序号 / 时间戳 / 歌词主文本垂直中线差 ≤ 1px',
    Number.isFinite(spreadO) && spreadO <= 1,
    J({ spreadO, alignO }),
  )

  // BX.p 全选后游标 = 首行首字；取消全选后为 null
  // v0 是 demo 首行且自带两个字级时间，故活动行派生游标应落在 (v0, 0)
  await ev(cdp, '__lrc.clearSel()')
  await ev(cdp, `__lrc.store.getState().selectLine(${J(v0)})`)
  await sleep(30)
  await ev(cdp, '__lrc.clickSelectAll()')
  await sleep(40)
  const wcP0 = await ev(cdp, '__lrc.wordCursor()')
  const selP0 = await ev(cdp, '__lrc.sel()')
  await ev(cdp, '__lrc.clickSelectAll()')
  await sleep(40)
  const wcP1 = await ev(cdp, '__lrc.wordCursor()')
  const selP1 = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BX.p 全选后游标 = 首行首字、取消全选后为 null',
    wcP0 !== null && wcP0.lineId === v0 && wcP0.wordIndex === 0 &&
      selP0.activeLineId === v0 &&
      wcP1 === null && selP1.lineIds.length === 0 && selP1.activeLineId === null,
    J({ wcP0, selP0, wcP1, selP1 }),
  )

  // BX.q Ctrl 切换后游标随 activeLine 走：落到无字级行 → null；切回有字级行 → 首字
  await ev(cdp, `__lrc.store.getState().selectLine(${J(v0)})`)
  await sleep(30)
  await ev(cdp, `__lrc.store.getState().toggleLineSelection(${J(v1)})`)
  await sleep(30)
  const wcQ0 = await ev(cdp, '__lrc.wordCursor()')
  const selQ0 = await ev(cdp, '__lrc.sel()')
  await ev(cdp, `__lrc.store.getState().toggleLineSelection(${J(v1)})`)
  await sleep(30)
  const wcQ1 = await ev(cdp, '__lrc.wordCursor()')
  const selQ1 = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BX.q Ctrl 切换后游标随 activeLine 走、无字级行为 null',
    selQ0.activeLineId === v1 && wcQ0 === null &&
      selQ1.activeLineId === v0 && wcQ1 !== null &&
      wcQ1.lineId === v0 && wcQ1.wordIndex === 0,
    J({ wcQ0, selQ0, wcQ1, selQ1 }),
  )

  // BX.r 历史非法态（有游标无选区）：打轴键先回退游标行并补选区，再落字
  await ev(
    cdp,
    `__lrc.store.setState({ selection: { lineIds: [], activeLineId: null, anchorLineId: null, entryIds: [] }, wordCursor: { lineId: ${J(v0)}, wordIndex: 0 } })`,
  )
  await ev(cdp, '__lrc.store.getState().setPlayhead(22222)')
  await ev(cdp, '__lrc.blur()')
  await sleep(40)
  const nR0 = await ev(cdp, '__lrc.logLen()')
  await keyPress(cdp, 'Space', ' ', 32)
  await sleep(80)
  const nR1 = await ev(cdp, '__lrc.logLen()')
  const selR = await ev(cdp, '__lrc.sel()')
  const timesR = await ev(cdp, `__lrc.wordTimes(${J(v0)})`)
  const wcR = await ev(cdp, '__lrc.wordCursor()')
  assert(
    checks,
    'BX.r 有游标无选区 → 打轴键落点并自愈选区',
    nR1 === nR0 + 1 &&
      timesR !== null && timesR[0] === 22222 &&
      selR.activeLineId === v0 && selR.lineIds.includes(v0) &&
      wcR !== null && wcR.lineId === v0 && wcR.wordIndex === 1,
    `${nR0}->${nR1} ${J({ selR, timesR, wcR })}`,
  )

  // BX.s Shift 范围选后游标落在 activeLine 首字，不再残留旧行
  await ev(cdp, `__lrc.store.getState().selectLine(${J(v1)})`)
  await sleep(30)
  await ev(cdp, `__lrc.store.getState().setWordCursor(${J(v1)}, 0)`)
  await sleep(20)
  await ev(cdp, `__lrc.store.getState().selectLineRange(${J(v0)})`)
  await sleep(30)
  const wcS = await ev(cdp, '__lrc.wordCursor()')
  const selS = await ev(cdp, '__lrc.sel()')
  assert(
    checks,
    'BX.s Shift 范围选后游标 = activeLine 首字、不残留旧行',
    wcS !== null && wcS.lineId === v0 && wcS.wordIndex === 0 &&
      selS.activeLineId === v0 && selS.anchorLineId === v1 &&
      selS.lineIds.includes(v0) && selS.lineIds.includes(v1),
    J({ wcS, selS }),
  )
}
