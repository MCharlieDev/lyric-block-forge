// harness/tests/N.mjs — 从 run.mjs tests 区整体搬出（文件树重构 · 轮 4 · B1），函数体逐字未改。
import { J, MOD, eq, ev, sleep } from '../lib/cdp.mjs'
import { assert, clickBlock } from '../lib/app.mjs'
import { setupAudio } from '../lib/audio.mjs'
import { setView } from '../lib/gestures.mjs'

// N. 选择层去类型化：Ctrl toggle 异类、Shift 范围跨类型全纳入
export default async function testN(cdp, checks) {
  // 新语义下未打轴块排到已打轴块之后 → 先撑开时长并把视口移到 l3~未打轴块区段（同 J）
  await setupAudio(cdp)
  const ids = await ev(cdp, '__lrc.ids()')
  const [, , , l3] = ids
  const u1 = await ev(cdp, `__lrc.addBlank('未打轴N1')`)
  await sleep(40)
  const u2 = await ev(cdp, `__lrc.addBlank('未打轴N2')`)
  await sleep(80)
  // 视口需同时覆盖首行 demo（~12s）与排在末尾的未打轴块（~31s）
  await setView(cdp, 11000, 22000)
  await sleep(120)

  // N1: Ctrl+点击异类（已打轴 l0 + 未打轴 u1）→ 正常加选
  await clickBlock(cdp, ids[0])
  await clickBlock(cdp, u1, MOD.ctrl)
  const s1 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'N.异类 Ctrl 加选 → [l0,u1]', eq(s1.lineIds, [ids[0], u1]) && s1.activeLineId === u1, J(s1))

  // N2: Ctrl 再点已打轴成员 → 正常减选
  await clickBlock(cdp, ids[0], MOD.ctrl)
  const s2 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'N.异类 Ctrl 减选 → [u1]', eq(s2.lineIds, [u1]), J(s2))

  // N3: Shift 范围跨类型全纳入（anchor=l3 → target=u2 → [l3,u1,u2]）
  await ev(cdp, '__lrc.clearSel()')
  await clickBlock(cdp, l3)
  await clickBlock(cdp, u2, MOD.shift)
  const s3 = await ev(cdp, '__lrc.sel()')
  assert(checks, 'N.Shift 范围跨类型全纳入 → [l3,u1,u2]', eq(s3.lineIds, [l3, u1, u2]), J(s3))
  assert(checks, 'N.Shift 范围 active=目标 u2', s3.activeLineId === u2, J(s3))
  assert(checks, 'N.Shift 范围 anchor=l3 不变', s3.anchorLineId === l3, J(s3))
}
