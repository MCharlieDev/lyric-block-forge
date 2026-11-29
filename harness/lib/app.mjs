// 应用域动作：输入合成、页面就绪/重置、状态读取，以及块级点击与拖动。
import { APP, J, ev, sleep } from './cdp.mjs'

export function mouse(cdp, type, x, y, o = {}) {
  return cdp.send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button: o.button ?? 'left',
    buttons: o.buttons ?? (type === 'mouseReleased' ? 0 : 1),
    clickCount: o.clickCount ?? 1,
    modifiers: o.modifiers ?? 0,
    pointerType: 'mouse',
  })
}

export async function keyPress(cdp, code, key, vk, modifiers = 0) {
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers,
  })
  await sleep(10)
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers,
  })
  await sleep(30)
}

/** Tab / Shift+Tab（Shift = 8）。原生焦点遍历由 CDP rawKeyDown 触发。 */
export async function pressTab(cdp, shift = false) {
  await keyPress(cdp, 'Tab', 'Tab', 9, shift ? 8 : 0)
}

export async function waitReady(cdp) {
  for (let i = 0; i < 400; i++) {
    let s
    try {
      s = await ev(cdp, 'window.__bootError ? ("err:" + window.__bootError) : (window.__bootReady === true ? "ready" : "wait")')
    } catch {
      s = 'wait'
    }
    if (s === 'ready') return
    if (typeof s === 'string' && s.startsWith('err:')) throw new Error(s)
    await sleep(50)
  }
  throw new Error('boot timeout')
}

/**
 * 清掉会话持久化库，保证每条用例仍从 demo 干净文档开始。
 *
 * 页面里的会话 store 收到 versionchange 会主动关连接（见 sessionStore.openDb），
 * 所以这里能等到真正的 success；blocked / error 也一律放行，避免 reset 卡死。
 */
async function deleteSessionDatabase(cdp) {
  try {
    await ev(
      cdp,
      `new Promise(function(resolve){
        try {
          var request = indexedDB.deleteDatabase('lrc-editor')
          request.onsuccess = function(){ resolve('deleted') }
          request.onerror = function(){ resolve('error') }
          request.onblocked = function(){ resolve('blocked') }
        } catch (e) { resolve('error') }
      })`,
    )
  } catch {
    // 页面执行上下文不可用：忽略，下一次 navigate 仍是干净启动
  }
}

export async function reset(cdp) {
  // 视口基准必须每次重置：BN 组会临时模拟 375×667 手机视口，
  // 若异常中断未恢复，会静默影响后续所有组（左右面板是否渲染）。
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  })
  // 先清会话库再导航：导航时 pagehide 的 flush 已被库的 versionchange 标记拦掉
  await deleteSessionDatabase(cdp)
  const loaded = cdp.waitEvent('Page.loadEventFired').catch(() => {})
  await cdp.send('Page.navigate', { url: APP + '?run=' + Date.now() })
  await loaded
  await waitReady(cdp)
  // 稳定一帧（等 layout / ResizeObserver 完成首次 fit）
  await sleep(150)
}

export async function readState(cdp, ids) {
  const [l0, l1, l2, l3] = ids
  return ev(
    cdp,
    `({ n: __lrc.logLen(),
        times: { l0: __lrc.times(${J(l0)}), l1: __lrc.times(${J(l1)}), l2: __lrc.times(${J(l2)}), l3: __lrc.times(${J(l3)}) },
        sel: __lrc.sel(),
        version: __lrc.state().document.version })`,
  )
}

export function assert(checks, name, cond, detail = '') {
  checks.push({ name, ok: !!cond, detail })
}

export async function clickBlock(cdp, id, modifiers = 0) {
  const p = await ev(cdp, `__lrc.point(${J(id)})`)
  if (!p) throw new Error('no rect for ' + id)
  const x = Math.round(p.x)
  const y = Math.round(p.y)
  const hit = await ev(cdp, `__lrc.elementAt(${x}, ${y})`)
  if (hit !== id) throw new Error(`click miss: at (${x},${y}) hit=${hit}, want ${id}`)
  await mouse(cdp, 'mousePressed', x, y, { modifiers, buttons: 1 })
  await sleep(15)
  await mouse(cdp, 'mouseReleased', x, y, { modifiers, buttons: 0 })
  await sleep(35)
}

/** 按下 → 两次 move 越过阈值 → 可选 mid 观测 → 松手。 */
export async function dragBlock(cdp, id, dx, mid) {
  const p = await ev(cdp, `__lrc.point(${J(id)})`)
  if (!p) throw new Error('no rect for ' + id)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  const hit = await ev(cdp, `__lrc.elementAt(${x0}, ${y0})`)
  if (hit !== id) throw new Error(`drag miss: at (${x0},${y0}) hit=${hit}, want ${id}`)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + Math.round(dx / 2), y0, { buttons: 1, button: 'left' })
  await sleep(15)
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(20)
  if (mid) await mid()
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
  return { x0, y0, x1: x0 + dx }
}

/**
 * 行首拖动：起拖点落在块左缘 4px 热区内（left + 2px，即 `point(id, -8)`）。
 * 与 {@link dragBlock} 同节奏（press → 半程 → 全程 → 可选观测 → release），
 * 但起拖点必须命中 `[data-line-start-handle]`，否则抛错（避免误走整块拖动）。
 */
export async function dragBlockEdge(cdp, id, dx, mid) {
  const p = await ev(cdp, `__lrc.point(${J(id)}, -8)`)
  if (!p) throw new Error('no rect for ' + id)
  const x0 = Math.round(p.x)
  const y0 = Math.round(p.y)
  const hit = await ev(cdp, `__lrc.elementAt(${x0}, ${y0})`)
  if (hit !== id) throw new Error(`edge drag miss: at (${x0},${y0}) hit=${hit}, want ${id}`)
  const onHandle = await ev(
    cdp,
    `(function(){var el=document.elementFromPoint(${x0},${y0});return !!(el&&el.closest('[data-line-start-handle]'))})()`,
  )
  if (onHandle !== true) throw new Error(`edge drag miss handle: at (${x0},${y0})`)
  await mouse(cdp, 'mousePressed', x0, y0, { buttons: 1 })
  await sleep(20)
  await mouse(cdp, 'mouseMoved', x0 + Math.round(dx / 2), y0, { buttons: 1, button: 'left' })
  await sleep(15)
  await mouse(cdp, 'mouseMoved', x0 + dx, y0, { buttons: 1, button: 'left' })
  await sleep(20)
  if (mid) await mid()
  await mouse(cdp, 'mouseReleased', x0 + dx, y0, { buttons: 0 })
  await sleep(60)
  return { x0, y0, x1: x0 + dx }
}

/** 块内首张字卡的屏幕左缘（px），用于验证「框动字不动」。 */
export const chipLeftExpr = (id) =>
  `(function(){var b=__lrc.block(${J(id)});if(!b)return null;var c=b.querySelector('[data-word-chip]');return c?c.getBoundingClientRect().left:null})()`

/** 块内 word 内层容器的 inline transform（反向位移的观测点）。 */
export const wordInnerTransformExpr = (id) =>
  `(function(){var b=__lrc.block(${J(id)});if(!b)return null;var d=b.querySelector('[data-word-inner]');return d?d.style.transform:null})()`

/**
 * 点击可见行 index 的删除按钮（走单行 removeLine）。
 * 行内「删除」按钮仅在面板不窄时渲染；收窄时回退到 ⋮ 弹窗底部菜单。
 * 两条路径都真实触发 onClick -> removeLine(line.id)。
 * @returns {'inline'|'sheet'} 实际走到的路径
 */
export async function deleteRow(cdp, index) {
  const count = await ev(cdp, '__lrc.rowDeleteCount()')
  if (count > index) {
    const ok = await ev(cdp, `__lrc.clickInlineDelete(${index})`)
    if (!ok) throw new Error('inline delete click failed: index=' + index)
    await sleep(60)
    return 'inline'
  }
  const opened = await ev(cdp, `__lrc.openSheet(${index})`)
  if (opened < 0) throw new Error('openSheet failed: index=' + index)
  await sleep(200)
  const ok = await ev(cdp, '__lrc.clickSheetDelete()')
  if (!ok) throw new Error('sheet delete click failed: index=' + index)
  await sleep(60)
  return 'sheet'
}
