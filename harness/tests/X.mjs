// harness/tests/X.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert } from '../lib/app.mjs'

// X. 设置持久化：默认三位、更新写回 localStorage、非法值白名单回退
export default async function testX(cdp, checks) {
  await sleep(120)
  const d = await ev(cdp, '__lrc.settings()')
  assert(checks, 'X.默认 timestampPrecisionMs=1（三位）', d.timestampPrecisionMs === 1, J(d))
  const s0 = await ev(cdp, '__lrc.storedSettingsRaw()')
  assert(checks, 'X.默认设置已持久化到 localStorage', typeof s0 === 'string' && s0.indexOf('"timestampPrecisionMs":1') >= 0, String(s0))

  await ev(cdp, '__lrc.updateSettings({ timestampPrecisionMs: 10 })')
  await sleep(150)
  const s1 = await ev(cdp, '__lrc.storedSettingsRaw()')
  assert(checks, 'X.改为两位后写回存储', typeof s1 === 'string' && s1.indexOf('"timestampPrecisionMs":10') >= 0, String(s1))

  const bad = await ev(
    cdp,
    `(function(){ var st = __lrc.settingsStore.getState(); st.hydrate({ timestampPrecisionMs: 7 }); return __lrc.settingsStore.getState().settings.timestampPrecisionMs; })()`,
  )
  assert(checks, 'X.非法精度 7 → 白名单回退 1', bad === 1, String(bad))

  await ev(cdp, '__lrc.updateSettings({ timestampPrecisionMs: 1 })')
  await sleep(80)
}
