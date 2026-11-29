// 手势与几何取值：滚轮/触摸/抽屉拖拽，以及视口几何与可命中点的只读取值。
import { J, ev, sleep } from './cdp.mjs'
import { mouse } from './app.mjs'

/** 绝对设定视口：起点 startMs + 可见 visibleMs；返回落定后的实际参数。 */
export async function setView(cdp, startMs, visibleMs) {
  const req = await ev(cdp, `__lrc.setView(${startMs}, ${visibleMs})`)
  await sleep(60)
  const info = await ev(cdp, '__lrc.viewInfo()')
  return { req, info }
}

/** 真实滚轮；不设 button（滚轮不是按键）。 */
export async function wheelAt(cdp, x, y, deltaX, deltaY, modifiers = 0) {
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel', x, y, deltaX, deltaY, modifiers, pointerType: 'mouse',
  })
}

export function pressAt(cdp, x, y, modifiers = 0) {
  return mouse(cdp, 'mousePressed', x, y, { buttons: 1, modifiers })
}

export function moveTo(cdp, x, y, modifiers = 0) {
  return mouse(cdp, 'mouseMoved', x, y, { buttons: 1, button: 'left', modifiers })
}
export function releaseAt(cdp, x, y, modifiers = 0) {
  return mouse(cdp, 'mouseReleased', x, y, { buttons: 0, modifiers })
}

/**
 * 真实触摸事件（需先 `Emulation.setTouchEmulationEnabled`）。
 *
 * `points` 是**当前全部按下**的手指；`touchEnd` / `touchCancel` 一律传空数组，
 * 由浏览器按缓存位置抬起（与 Puppeteer Touchscreen 同口径）。
 */
export function touch(cdp, type, points) {
  return cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p) => ({
      x: p.x, y: p.y, id: p.id ?? 0, radiusX: 4, radiusY: 4, force: 1,
    })),
  })
}

export async function touchStart(cdp, points) {
  await touch(cdp, 'touchStart', points)
  await sleep(40)
}

export async function touchMove(cdp, points) {
  await touch(cdp, 'touchMove', points)
  await sleep(30)
}

export async function touchEnd(cdp) {
  await touch(cdp, 'touchEnd', [])
  await sleep(60)
}

/**
 * 在底部抽屉把手中心按住并向下拖 `dy` 像素后松手。
 *
 * 必须走 CDP 真实鼠标事件：合成 `PointerEvent` + `setPointerCapture` 会抛
 * `InvalidPointerId`，只有 trusted 事件能驱动把手拖拽与吸附。
 */
export async function dragSheetDown(cdp, dy, steps = 6) {
  const start = await ev(
    cdp,
    `(function(){
      var el = document.querySelector('[data-sheet-handle]');
      if (el === null) return null;
      var b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    })()`,
  )
  if (start === null) return { dragged: false }
  const x = Math.round(start.x)
  const y0 = Math.round(start.y)
  await pressAt(cdp, x, y0)
  await sleep(30)
  for (let i = 1; i <= steps; i += 1) {
    await moveTo(cdp, x, Math.round(y0 + (dy * i) / steps))
    await sleep(25)
  }
  await releaseAt(cdp, x, Math.round(y0 + dy))
  // 等 200ms 吸附动画 / 关闭后的卸载
  await sleep(300)
  return { dragged: true, x, y0 }
}

/**
 * 按住高度分割线中心拖动 `dy` 像素后松手。
 *
 * 同样必须走 CDP 真实鼠标事件（分割线也调了 `setPointerCapture`）。
 * 目标点会被夹进视口内：CDP 对视口外坐标不可靠，猛拖到边界需要调用多次，
 * 每次都从分割线的新位置重新起按，位移会自然累加。
 */
export async function dragSplitter(cdp, dy, steps = 6) {
  const start = await ev(
    cdp,
    `(function(){
      var el = document.querySelector('[data-column-splitter]');
      if (el === null) return null;
      var b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    })()`,
  )
  if (start === null) return { dragged: false }
  const innerHeight = await ev(cdp, 'window.innerHeight')
  const x = Math.round(start.x)
  const y0 = Math.round(start.y)
  const yEnd = Math.min(innerHeight - 2, Math.max(2, Math.round(y0 + dy)))
  await pressAt(cdp, x, y0)
  await sleep(30)
  for (let i = 1; i <= steps; i += 1) {
    await moveTo(cdp, x, Math.round(y0 + ((yEnd - y0) * i) / steps))
    await sleep(25)
  }
  await releaseAt(cdp, x, yEnd)
  await sleep(150)
  return { dragged: true, x, y0, yEnd }
}

/** 相邻去重后的采样序列（只看落在 [lo, hi] 的值），用于数"中间值个数"。 */
export function distinctValues(samples, lo, hi) {
  const out = []
  for (const s of samples) {
    const v = s.s
    if (v < lo || v > hi) continue
    if (out.length === 0 || Math.abs(out[out.length - 1] - v) > 0.5) out.push(v)
  }
  return out
}

export async function viewStart(cdp) {
  return ev(cdp, '__lrc.viewStartMs()')
}

/** 视口几何（pixelsPerMs / viewportWidthPx / durationMs），用于运行时现算期望值。 */
export async function viewGeom(cdp) {
  const info = await ev(cdp, '__lrc.viewInfo()')
  return info
}

/** 选一个当前可见的歌词块，返回其命中点。 */
export async function pickBlockPoint(cdp) {
  const ids = await ev(cdp, '__lrc.ids()')
  for (const id of ids) {
    const p = await ev(cdp, `__lrc.point(${J(id)})`)
    if (!p) continue
    const hit = await ev(cdp, `__lrc.elementAt(${Math.round(p.x)}, ${Math.round(p.y)})`)
    if (hit === id) return { id, x: Math.round(p.x), y: Math.round(p.y) }
  }
  throw new Error('no clickable block')
}

/** 时间轴条内的一个可命中点（ruler 中点，兜底 hint 宿主中点），供滚轮定位。 */
export async function stripPoint(cdp) {
  const r = (await ev(cdp, '__lrc.rulerRect()')) || (await ev(cdp, '__lrc.hintHostRect()'))
  if (!r || !(r.width > 0)) throw new Error('no strip point')
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
}
