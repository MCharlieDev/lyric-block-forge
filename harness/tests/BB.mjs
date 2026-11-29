// harness/tests/BB.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, reset } from '../lib/app.mjs'
import { SETTINGS_ALL_ITEM_IDS, ensureSettings, setSettingsControl } from './_shared.mjs'

// BB：设置面板（固定搜索框 / 滚动内容 / 固定 footer / 过滤 / 吸附四项 / 既有项回归）
export default async function testBB(cdp, checks) {
  await ensureSettings(cdp)

  // a：面板定高 + 搜索框不随内容滚动 + footer 贴底
  const panel = await ev(cdp, '__lrc.settingsPanelRect()')
  assert(checks, 'BB.a 面板高=420', !!panel && Math.abs(panel.height - 420) <= 2, `h=${panel && panel.height}`)
  const searchTop0 = (await ev(cdp, '__lrc.settingsSearchRect()')).top
  const scrolled = await ev(cdp, '__lrc.settingsScrollSet(200)')
  await sleep(40)
  const searchTop1 = (await ev(cdp, '__lrc.settingsSearchRect()')).top
  assert(checks, 'BB.a 内容区可滚动', typeof scrolled === 'number' && scrolled > 0, String(scrolled))
  assert(checks, 'BB.a 搜索框不随滚动移动', Math.abs(searchTop1 - searchTop0) <= 0.5, `${searchTop0} -> ${searchTop1}`)
  const footer = await ev(cdp, '__lrc.settingsFooterRect()')
  assert(checks, 'BB.a footer 贴面板底', !!footer && !!panel && Math.abs(footer.bottom - panel.bottom) <= 2, `f=${footer && footer.bottom} p=${panel && panel.bottom}`)

  // b：过滤（段标题命中 / 项命中 / 清空）
  await ev(cdp, `__lrc.settingsSearchSet('界面')`); await sleep(40)
  let secs = await ev(cdp, '__lrc.settingsVisibleSections()')
  assert(checks, 'BB.b 「界面」段=[ui]', eq(secs, ['ui']), J(secs))
  let items = await ev(cdp, '__lrc.settingsVisibleItems()')
  assert(checks, 'BB.b 「界面」项=2', eq(items, ['closeDialogOnBackdropClick', 'confirmMajorChange']), J(items))
  await ev(cdp, `__lrc.settingsSearchSet('合并容差')`); await sleep(40)
  secs = await ev(cdp, '__lrc.settingsVisibleSections()')
  assert(checks, 'BB.b 「合并容差」段=[import]', eq(secs, ['import']), J(secs))
  items = await ev(cdp, '__lrc.settingsVisibleItems()')
  assert(checks, 'BB.b 「合并容差」项=[mergeToleranceMs]', eq(items, ['mergeToleranceMs']), J(items))
  await ev(cdp, `__lrc.settingsSearchSet('')`); await sleep(40)
  secs = await ev(cdp, '__lrc.settingsVisibleSections()')
  assert(checks, 'BB.b 清空段=5', eq(secs, ['import', 'ui', 'export', 'follow', 'snap']), J(secs))
  items = await ev(cdp, '__lrc.settingsVisibleItems()')
  const gotIds = [...items].sort()
  const expIds = [...SETTINGS_ALL_ITEM_IDS].sort()
  const extraIds = gotIds.filter((id) => expIds.indexOf(id) < 0)
  const missingIds = expIds.filter((id) => gotIds.indexOf(id) < 0)
  assert(checks, 'BB.b 清空项集合=期望 15 项', extraIds.length === 0 && missingIds.length === 0, `多=${J(extraIds)} 缺=${J(missingIds)}`)

  // c：空态
  await ev(cdp, `__lrc.settingsSearchSet('zzzqqq')`); await sleep(40)
  assert(checks, 'BB.c 无匹配空态', (await ev(cdp, '__lrc.settingsEmpty()')) === true, '')
  await ev(cdp, `__lrc.settingsSearchSet('')`); await sleep(40)

  // d：吸附四项默认 / 持久化 / 非法回退 / 总开关置灰 / 恢复默认
  const d0 = await ev(cdp, '__lrc.settings()')
  const four0 = [d0.snapEnabled, d0.snapToPlayhead, d0.snapToLineTimes, d0.snapToGrid]
  assert(checks, 'BB.d 默认吸附 [T,T,T,F]', eq(four0, [true, true, true, false]), J(four0))
  await ev(cdp, `__lrc.updateSettings({ snapEnabled: false, snapToPlayhead: false, snapToLineTimes: false, snapToGrid: true })`)
  await sleep(400)
  const raw = await ev(cdp, '__lrc.storedSettingsRaw()')
  assert(checks, 'BB.d 写盘四 key', typeof raw === 'string' && raw.indexOf('"snapEnabled":false') >= 0 && raw.indexOf('"snapToPlayhead":false') >= 0 && raw.indexOf('"snapToLineTimes":false') >= 0 && raw.indexOf('"snapToGrid":true') >= 0, String(raw).slice(0, 260))
  const bad = await ev(cdp, `__lrc.hydrateSettings({ snapEnabled: 'yes', snapToPlayhead: 1, snapToLineTimes: null, snapToGrid: 'x' })`)
  const fourBad = [bad.snapEnabled, bad.snapToPlayhead, bad.snapToLineTimes, bad.snapToGrid]
  assert(checks, 'BB.d 非法吸附回退 [T,T,T,F]', eq(fourBad, [true, true, true, false]), J(fourBad))
  await ev(cdp, `__lrc.updateSettings({ snapEnabled: false })`); await sleep(60)
  const dis = [await ev(cdp, `__lrc.settingsItemDisabled('snapToPlayhead')`), await ev(cdp, `__lrc.settingsItemDisabled('snapToLineTimes')`), await ev(cdp, `__lrc.settingsItemDisabled('snapToGrid')`)]
  assert(checks, 'BB.d 总开关关 → 三子项 disabled', eq(dis, [true, true, true]), J(dis))
  assert(checks, 'BB.d 恢复默认在 footer', (await ev(cdp, '__lrc.settingsResetInFooter()')) === true, '')
  await ev(cdp, '__lrc.clickSettingsReset()'); await sleep(80)
  const d1 = await ev(cdp, '__lrc.settings()')
  const four1 = [d1.snapEnabled, d1.snapToPlayhead, d1.snapToLineTimes, d1.snapToGrid]
  assert(checks, 'BB.d 恢复默认 → 四项 [T,T,T,F]', eq(four1, [true, true, true, false]), J(four1))

  // e：既有 11 项 DOM 驱动回归（改值 → 落盘 → 重载保持）
  const target = {
    bilingualEnabled: false,
    bilingualSeparator: '/',
    primaryLanguage: 'ja',
    mergeToleranceMs: 120,
    metadataPrefixMode: 'meta+line',
    closeDialogOnBackdropClick: true,
    confirmMajorChange: false,
    timestampPrecisionMs: 10,
    followResumeMode: 'pause',
    pauseAudioOnPan: false,
    pauseAudioOnSeek: false,
  }
  for (const [id, value] of Object.entries(target)) {
    await setSettingsControl(cdp, id, value)
    await sleep(40)
  }
  await sleep(500)
  const raw2 = await ev(cdp, '__lrc.storedSettingsRaw()')
  for (const [id, value] of Object.entries(target)) {
    const token = `"${id}":${JSON.stringify(value)}`
    assert(checks, `BB.e 写盘 ${id}`, typeof raw2 === 'string' && raw2.indexOf(token) >= 0, `${token} @ ${String(raw2).slice(0, 240)}`)
  }
  await reset(cdp)
  await sleep(250)
  const back = await ev(cdp, '__lrc.settings()')
  for (const [id, value] of Object.entries(target)) {
    assert(checks, `BB.e 重载保持 ${id}`, eq(back[id], value), `${J(back[id])} vs ${J(value)}`)
  }

  // f/g/h：元数据前缀三态的界面可达性（BB.e 的 reset 已关面板，这里重新打开，不清存储）
  await ev(cdp, '__lrc.openSettings()'); await sleep(80)
  await ev(cdp, `__lrc.settingsSearchSet('前缀')`); await sleep(40)
  const prefixItems = await ev(cdp, '__lrc.settingsVisibleItems()')
  assert(checks, 'BB.f 搜索「前缀」→ 命中 metadataPrefixMode', Array.isArray(prefixItems) && prefixItems.indexOf('metadataPrefixMode') >= 0, J(prefixItems))
  const opts = await ev(cdp, `__lrc.settingsSelectOptions('metadataPrefixMode')`)
  const optValues = (opts || []).map((o) => o.value)
  const optLabels = (opts || []).map((o) => o.label)
  assert(checks, 'BB.g 三态 option 值', eq(optValues, ['off', 'meta', 'meta+line']), J(optValues))
  assert(checks, 'BB.h 三态 option 文案', eq(optLabels, ['关', '仅元数据', '元数据 + 保留歌词行']), J(optLabels))
  await ev(cdp, `__lrc.settingsSearchSet('')`); await sleep(40)
}
