// harness/tests/BC.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B2），函数体逐字未改。
import { J, ev, sleep } from '../lib/cdp.mjs'
import { assert, reset } from '../lib/app.mjs'

// BC：元数据前缀 mode 的旧值迁移（boot 读盘路径 + store 白名单路径）
export default async function testBC(cdp, checks) {
  const KEY = 'lrc-editor:lrc-editor/settings'
  // boot 路径：写旧形状 → 重载 → App 启动读盘走 normalizeSettings 迁移
  const seedAndReset = async (raw) => {
    await ev(cdp, `localStorage.setItem(${J(KEY)}, ${J(JSON.stringify(raw))})`)
    await reset(cdp)
  }

  // a：旧 true → meta（boot 读盘迁移）
  await seedAndReset({ metadataPrefixEnabled: true })
  const a1 = await ev(cdp, '__lrc.settings()')
  assert(checks, 'BC.a1 旧 true → meta', a1.metadataPrefixMode === 'meta', String(a1.metadataPrefixMode))
  // a2/a3：惰性写回发生在 React effect，落盘有时序 → 有界轮询（等新键出现，~1.5s 超时）
  let raw = null
  for (let i = 0; i < 30; i += 1) {
    raw = await ev(cdp, '__lrc.storedSettingsRaw()')
    if (typeof raw === 'string' && raw.indexOf('"metadataPrefixMode":"meta"') >= 0) break
    await sleep(50)
  }
  assert(checks, 'BC.a2 惰性写回 → meta', typeof raw === 'string' && raw.indexOf('"metadataPrefixMode":"meta"') >= 0, String(raw).slice(0, 240))
  assert(checks, 'BC.a3 旧键写回后消失', typeof raw === 'string' && raw.indexOf('metadataPrefixEnabled') < 0, String(raw).slice(0, 240))

  // b：旧 false → off（boot 读盘迁移）
  await seedAndReset({ metadataPrefixEnabled: false })
  const b = await ev(cdp, '__lrc.settings()')
  assert(checks, 'BC.b 旧 false → off', b.metadataPrefixMode === 'off', String(b.metadataPrefixMode))

  // c：旧键缺失 → off（boot 读盘迁移）
  await seedAndReset({})
  const c = await ev(cdp, '__lrc.settings()')
  assert(checks, 'BC.c 旧键缺失 → off', c.metadataPrefixMode === 'off', String(c.metadataPrefixMode))

  // d：store 路径 —— 非法新值 → off（白名单回退）
  const d = await ev(cdp, `__lrc.hydrateSettings({ metadataPrefixMode: '垃圾' })`)
  assert(checks, 'BC.d 非法新值 → off', d.metadataPrefixMode === 'off', J(d.metadataPrefixMode))

  // e：store 路径 —— 合法新值 meta+line 保留
  const e = await ev(cdp, `__lrc.hydrateSettings({ metadataPrefixMode: 'meta+line' })`)
  assert(checks, 'BC.e 合法新值 → meta+line', e.metadataPrefixMode === 'meta+line', J(e.metadataPrefixMode))

  // f：store 路径 —— 新旧并存，新字段优先
  const f = await ev(cdp, `__lrc.hydrateSettings({ metadataPrefixEnabled: true, metadataPrefixMode: 'off' })`)
  assert(checks, 'BC.f 新旧并存新字段优先 → off', f.metadataPrefixMode === 'off', J(f.metadataPrefixMode))
}
