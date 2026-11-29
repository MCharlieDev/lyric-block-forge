import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import {
  FOLLOW_ANIMATION_MS,
  OVERSCAN_RATIO,
  REWINDOW_RATIO,
  WHEEL_LERP,
  WHEEL_REFERENCE_FRAME_MS,
  WHEEL_SETTLE_THRESHOLD_PX,
} from './constants'
import { followRatiosFor } from './followRatios'
import { clampPixelsPerMs, fitPixelsPerMs, timeToX, xToTime, type TimeView } from './timeMap'
import { useEditorStore } from '../stores/editorStore'

/**
 * 时间轴同步内核 —— 整套"同生共死"的唯一真相源。
 *
 * ## 为什么不用原生滚动
 * 原生滚动容器里，波形（canvas）与歌词块（DOM）各自滚动，浏览器对两者
 * 的合成时机与亚像素取整并不一致，缩放到字级时会看到波形与歌词错开半像素。
 * 这里把三层的定位统一成一次 `translate3d` 写入，天然对齐。
 *
 * ## 模型
 * - `viewStartMs`（视口左边缘时间）与 `pixelsPerMs`（缩放）是**唯一状态**；
 * - 所有图层从 {@link TimelineViewportKernel.getFrame} 取同一帧的换算结果；
 * - 平移、缩放只改这两个值，再 `invalidate()`，由内核自己的 rAF 统一广播，
 *   因此同一帧内所有图层看到的是同一份数值 —— 这就是"同生共死"。
 *
 * ## 两级订阅
 * - {@link TimelineViewportKernel.subscribeFrame}：每帧命令式回调，
 *   用于写 `transform` 与重绘 canvas，**不触发 React 重渲染**；
 * - {@link TimelineViewportKernel.subscribe}：仅当"渲染窗口"变化时才通知，
 *   供 `useSyncExternalStore` 驱动 React 重渲染列表。
 *
 * 滚动过程中绝大多数帧只走前者，这也是零重渲染滚动的关键。
 */

/** 渲染窗口：视口外扩一圈 overscan 后的时间区间，列表只需渲染这一段。 */
export interface RenderWindow {
  /** 窗口起点（毫秒） */
  startMs: number
  /** 窗口终点（毫秒） */
  endMs: number
}

/** 供 React 消费的快照：窗口 + 缩放。 */
export interface TimelineSnapshot {
  /** 渲染窗口起点（毫秒） */
  windowStartMs: number
  /** 渲染窗口终点（毫秒） */
  windowEndMs: number
  /** 缩放：每毫秒像素 */
  pixelsPerMs: number
  /** 内容总时长（毫秒） */
  durationMs: number
  /** 缩放下限（铺满视口），用于限制缩放控件 */
  minPixelsPerMs: number
  /** 视口宽度（像素） */
  viewportWidthPx: number
}

/** 每帧广播的帧状态。**用同一个对象复用**，回调里不要长期持有。 */
export interface TimelineFrame {
  /** 当前时间映射 */
  view: TimeView
  /** 当前渲染窗口 */
  window: RenderWindow
}

/** 帧回调。 */
export type TimelineFrameListener = (frame: TimelineFrame) => void

/** 进行中的跟随动画状态。 */
interface FollowAnimation {
  fromStartMs: number
  toStartMs: number
  /** 动画起始时间（`performance.now()` 时基，与 rAF 时间戳同源）。 */
  startedAtMs: number
  /** 独立 rAF 句柄（不能复用一次性 `scheduleFrame`）。 */
  handle: number
}

/** 时间轴同步内核。 */
export interface TimelineViewportKernel {
  /** 绑定视口元素（负责测量尺寸与监听尺寸变化）；传 `null` 解绑。 */
  attachViewport(element: HTMLElement | null): void
  /** 设置内容总时长（毫秒）。首次设置会自动缩放至铺满。 */
  setDuration(durationMs: number): void

  /** 读取 React 快照。未变化时返回同一对象引用。 */
  getSnapshot(): TimelineSnapshot
  /** 读取当前帧状态。回调内不要长期持有。 */
  getFrame(): TimelineFrame
  /** 读取视口尺寸。 */
  getViewportSize(): { widthPx: number }

  /** 订阅窗口变化（驱动 React 重渲染）。 */
  subscribe(listener: () => void): () => void
  /** 订阅每帧（命令式写 transform / 重绘 canvas）。 */
  subscribeFrame(listener: TimelineFrameListener): () => void
  /** 标记需要重绘一帧。 */
  invalidate(): void

  /** 在时间轴上平移：正数表示视口向未来方向移动。 */
  panByPixels(dxPx: number): void
  /**
   * 滚轮平移：只累积"目标位移"，由内核按 dt 做阻尼插值平滑跟随。
   *
   * @param deltaPx 本次滚轮的位移（像素），正数表示视口向未来方向移动
   */
  panByWheel(deltaPx: number): void
  /** 注册滚轮收敛回调（视口停下时触发一次）；传 `null` 清除。 */
  setWheelSettleHandler(handler: (() => void) | null): void
  /** 以给定的像素/秒速度持续自动平移（滚动条边缘自动滚），速度 0 即停止。 */
  startAutoPan(velocityPxPerSecond: number): void
  /** 停止边缘自动平移（幂等）。 */
  stopAutoPan(): void
  /** 以视口内某个横坐标为锚点缩放。 */
  zoomAt(anchorXPx: number, factor: number): void
  /** 缩放到完整显示全部内容。 */
  zoomToFit(): void
  /** 播放中自动跟随播放头（越过视口右侧阈值才推动）。 */
  followPlayhead(timeMs: number): void
  /** 立即取消进行中的跟随动画（用户手势打断时调用）。 */
  cancelFollowAnimation(): void
  /** 挂起跟随（拖歌词块期间），并取消进行中的动画。 */
  suspendFollow(): void
  /** 仅解除挂起，不改动跟随状态（用于"按块但未真正拖动"的点击）。 */
  clearFollowSuspension(): void
  /**
   * 按设置恢复跟随。
   *
   * - `snap`：立即拉回（带动画）；`pause`：进入跟随暂停态（B 模式）。
   */
  resumeFollow(mode: 'snap' | 'pause', timeMs: number): void
  /** 设置或清除"跟随暂停"（B 模式下手动平移即进入暂停）。 */
  setFollowPaused(paused: boolean): void
  /** 把视口拉回播放头（带动画）并恢复跟随（"归位"按钮）。 */
  snapViewToPlayhead(timeMs: number): void
  /** 释放内部资源。 */
  destroy(): void
}

/** 初始缩放：20 像素 / 秒。首次拿到时长后会被 `zoomToFit` 覆盖。 */
const INITIAL_PIXELS_PER_MS = 0.02

/**
 * 创建时间轴同步内核。
 *
 * @returns 内核实例
 */
export function createTimelineViewportKernel(): TimelineViewportKernel {
  let viewportEl: HTMLElement | null = null
  let resizeObserver: ResizeObserver | null = null

  let viewportWidthPx = 0

  let durationMs = 0
  let viewStartMs = 0
  let pixelsPerMs = INITIAL_PIXELS_PER_MS
  let minPixelsPerMs = INITIAL_PIXELS_PER_MS

  let window_: RenderWindow = { startMs: 0, endMs: 0 }
  /** 首次拿到"宽度 + 时长"时自动铺满，只做一次 */
  let needsFit = true

  const snapshotListeners = new Set<() => void>()
  const frameListeners = new Set<TimelineFrameListener>()

  let frameHandle: number | null = null

  /* ------------------------------------------------------------------ *
   * 跟随控制
   * ------------------------------------------------------------------ */

  /** B 模式：手动平移后进入"跟随暂停"，视口不再自动移动。 */
  let followPaused = false
  /** 拖歌词块期间挂起跟随（无论何种模式），避免拖不准。 */
  let followSuspended = false

  /** 进行中的跟随动画；非空时 `followPlayhead` 直接返回，避免重复翻页。 */
  let animation: FollowAnimation | null = null

  /* ------------------------------------------------------------------ *
   * 滚轮阻尼插值 / 边缘自动平移
   * ------------------------------------------------------------------ */

  /** 滚轮累积的目标视口起点（末尾会被夹进合法范围）。 */
  let wheelTargetStartMs = 0
  /** 滚轮当前插值到的视口起点。 */
  let wheelCurrentStartMs = 0
  /** 滚轮插值循环的 rAF 句柄；非空表示循环在跑。 */
  let wheelHandle: number | null = null
  /** 滚轮收敛（视口停下）时触发一次的回调。 */
  let wheelSettleHandler: (() => void) | null = null
  /**
   * 滚轮平移期间屏蔽跟随（内核自持，独立于 `followSuspended`）。
   *
   * 不能复用全局 `followSuspended`：滚轮若在收敛前被 `panByPixels`
   * （ctrl+滚轮缩放 / 点滚动条轨道）打断，全局挂起会永久卡死、
   * 让跟随彻底失效。这里与滚轮循环同生共死（起于首帧、止于收敛或取消）。
   */
  let wheelSuspendsFollow = false

  /** 边缘自动平移的当前速度（像素/秒），0 表示不移动。 */
  let autoPanVelocity = 0
  /** 边缘自动平移循环的 rAF 句柄；非空表示循环在跑。 */
  let autoPanHandle: number | null = null

  // 帧状态复用同一个对象，避免 60fps 下持续分配
  const frame: TimelineFrame = { view: { startMs: 0, pixelsPerMs: INITIAL_PIXELS_PER_MS }, window: window_ }

  let snapshot: TimelineSnapshot = {
    windowStartMs: 0,
    windowEndMs: 0,
    pixelsPerMs: INITIAL_PIXELS_PER_MS,
    durationMs: 0,
    minPixelsPerMs: INITIAL_PIXELS_PER_MS,
    viewportWidthPx: 0,
  }

  /** 视口宽度换算成的时间长度（毫秒）。 */
  const visibleMs = (): number => (pixelsPerMs > 0 ? viewportWidthPx / pixelsPerMs : 0)

  /** 重算渲染窗口（含 overscan）。 */
  const computeWindow = (): RenderWindow => {
    const span = visibleMs()
    const overscan = span * OVERSCAN_RATIO
    return { startMs: viewStartMs - overscan, endMs: viewStartMs + span + overscan }
  }

  /**
   * 视口相对窗口锚点漂移过多、或窗口已容不下当前视口时重算窗口。
   *
   * 窗口 = 视口左右各外扩 `OVERSCAN_RATIO × 视口宽度`，
   * 因此只要视口没有跑到窗口边缘附近，就不必重建 —— 这是"滚动不重渲染"的前提。
   */
  const rewindowIfNeeded = (): void => {
    const span = visibleMs()
    const overscan = span * OVERSCAN_RATIO
    const windowSpan = window_.endMs - window_.startMs
    const requiredSpan = span * (1 + 2 * OVERSCAN_RATIO)
    const drift = viewStartMs - (window_.startMs + overscan)
    const tooSmall = windowSpan < requiredSpan * 0.999
    const drifted = Math.abs(drift) > overscan * REWINDOW_RATIO
    if (tooSmall || drifted) window_ = computeWindow()
  }

  const scheduleFrame = (): void => {
    if (frameHandle !== null) return
    frameHandle = window.requestAnimationFrame(() => {
      frameHandle = null
      frame.view.startMs = viewStartMs
      frame.view.pixelsPerMs = pixelsPerMs
      frame.window = window_
      for (const listener of frameListeners) listener(frame)
    })
  }

  /** 提交一次状态变更：修窗口 → 视需要通知 React → 广播一帧。 */
  const commit = (): void => {
    // 视口变宽（例如右侧面板收起）后，原来的 viewStartMs 可能已经越过末尾，
    // 会把内容推到左边、右边留一片空白，所以每次提交前先夹一次。
    const maxStartMs = Math.max(0, durationMs - visibleMs())
    if (viewStartMs > maxStartMs) viewStartMs = maxStartMs
    rewindowIfNeeded()
    minPixelsPerMs = viewportWidthPx > 0 && durationMs > 0 ? fitPixelsPerMs(durationMs, viewportWidthPx) : minPixelsPerMs
    if (
      snapshot.windowStartMs !== window_.startMs ||
      snapshot.windowEndMs !== window_.endMs ||
      snapshot.pixelsPerMs !== pixelsPerMs ||
      snapshot.durationMs !== durationMs ||
      snapshot.minPixelsPerMs !== minPixelsPerMs ||
      snapshot.viewportWidthPx !== viewportWidthPx
    ) {
      snapshot = {
        windowStartMs: window_.startMs,
        windowEndMs: window_.endMs,
        pixelsPerMs,
        durationMs,
        minPixelsPerMs,
        viewportWidthPx,
      }
      for (const listener of snapshotListeners) listener()
    }
    scheduleFrame()
  }

  /** 把视口起点夹进合法范围 `[0, durationMs - 视口时长]`。 */
  const clampStartMs = (nextStartMs: number): number => {
    const maxStart = Math.max(0, durationMs - visibleMs())
    return Math.min(maxStart, Math.max(0, nextStartMs))
  }

  /** 应用一组新的视口参数（含边界裁剪）。 */
  const applyView = (nextStartMs: number, nextPixelsPerMs: number): void => {
    pixelsPerMs = Math.max(nextPixelsPerMs, 1e-9)
    viewStartMs = clampStartMs(nextStartMs)
    commit()
  }

  /** 跟随目标：把 `timeMs` 放到视口复位比例处所需的视口起点（窄屏 0.15，桌面 0.2）。 */
  const followTargetStartMs = (timeMs: number): number =>
    timeMs - (viewportWidthPx * followRatiosFor(viewportWidthPx).target) / pixelsPerMs

  /** 停止进行中的跟随动画（幂等）。 */
  const stopFollowAnimation = (): void => {
    if (animation === null) return
    window.cancelAnimationFrame(animation.handle)
    animation = null
  }

  /**
   * 启动一段平滑跟随动画。
   *
   * 用**独立 rAF 循环**（`scheduleFrame` 是一次性去重帧，不能当循环用），
   * 每帧 `applyView` → `commit`，因此所有图层在同一帧看到同一份数值。
   */
  const startFollowAnimation = (targetStartMs: number): void => {
    stopFollowAnimation()
    const target = clampStartMs(targetStartMs)
    if (Math.abs(target - viewStartMs) < 0.5) return
    const anim: FollowAnimation = {
      fromStartMs: viewStartMs,
      toStartMs: target,
      startedAtMs: performance.now(),
      handle: 0,
    }
    animation = anim
    const step = (now: number): void => {
      if (animation !== anim) return
      const t = Math.min(1, (now - anim.startedAtMs) / FOLLOW_ANIMATION_MS)
      const eased = t * t * (3 - 2 * t) // smoothstep：起止平缓
      if (t >= 1) {
        animation = null
        // 结束对齐精确目标，避免浮点残差
        applyView(anim.toStartMs, pixelsPerMs)
        return
      }
      applyView(anim.fromStartMs + (anim.toStartMs - anim.fromStartMs) * eased, pixelsPerMs)
      anim.handle = window.requestAnimationFrame(step)
    }
    anim.handle = window.requestAnimationFrame(step)
  }

  /** 停止滚轮插值循环（幂等，不触发收敛回调）。滚轮屏蔽跟随随之解除。 */
  const stopWheelLerp = (): void => {
    wheelSuspendsFollow = false
    if (wheelHandle === null) return
    window.cancelAnimationFrame(wheelHandle)
    wheelHandle = null
  }

  /**
   * 启动滚轮插值循环。
   *
   * 与跟随动画一样用**独立 rAF**（`scheduleFrame` 是一次性去重帧，不能当循环用），
   * 每帧按 dt 做帧率无关的 lerp 并 `applyView`，因此 120/144Hz 与 60Hz 手感一致。
   */
  const startWheelLerp = (): void => {
    let lastTs = performance.now()
    const step = (now: number): void => {
      if (wheelHandle === null) return
      const dt = now - lastTs
      lastTs = now
      const ppms = pixelsPerMs
      // 帧率无关：把每帧收敛比例换算成与 dt 对应的等效比例
      // dt 下界防呆：rAF 时间戳可能早于手势内取的 performance.now()，
      // 负数指数会让 alpha < 0 使视口反向移动一帧（thumb 反向抽搐）。
      const safeDt = Math.max(0, dt)
      const alpha = 1 - Math.pow(1 - WHEEL_LERP, safeDt / WHEEL_REFERENCE_FRAME_MS)
      wheelCurrentStartMs += (wheelTargetStartMs - wheelCurrentStartMs) * alpha
      // 残差换算成像素小于阈值即视为收敛：对齐精确目标、停循环、回调一次
      if (Math.abs(wheelTargetStartMs - wheelCurrentStartMs) * ppms < WHEEL_SETTLE_THRESHOLD_PX) {
        wheelCurrentStartMs = wheelTargetStartMs
        applyView(wheelCurrentStartMs, ppms)
        stopWheelLerp()
        const handler = wheelSettleHandler
        if (handler !== null) handler()
        return
      }
      applyView(wheelCurrentStartMs, ppms)
      wheelHandle = window.requestAnimationFrame(step)
    }
    wheelHandle = window.requestAnimationFrame(step)
  }

  /** 停止边缘自动平移（幂等，清速度）。 */
  const stopAutoPan = (): void => {
    autoPanVelocity = 0
    if (autoPanHandle === null) return
    window.cancelAnimationFrame(autoPanHandle)
    autoPanHandle = null
  }

  /**
   * 启动 / 更新边缘自动平移循环。
   *
   * 速度与分帧无关：每帧按 `velocity(像素/秒) × dt(秒)` 积分位移，
   * 到内容边界（位置被夹住不再变化）或速度归零即停。
   */
  const startAutoPanLoop = (velocityPxPerSecond: number): void => {
    if (velocityPxPerSecond === 0) {
      stopAutoPan()
      return
    }
    autoPanVelocity = velocityPxPerSecond
    // 已在跑：只更新速度，不重启循环，避免逐次 pointermove 造成抖动
    if (autoPanHandle !== null) return
    let lastTs = performance.now()
    const step = (now: number): void => {
      if (autoPanHandle === null) return
      const dt = now - lastTs
      lastTs = now
      const ppms = pixelsPerMs
      const before = viewStartMs
      // dt 下界防呆（同 startWheelLerp）：防止负 dt 造成方向反转
      const safeDt = Math.max(0, dt)
      applyView(viewStartMs + (autoPanVelocity * safeDt) / 1000 / ppms, ppms)
      // 位置没变且本帧确有推进量 = 已顶到内容边界（被 clamp 住），停止。
      // 必须带上 safeDt > 0 守卫：首帧 rAF 时间戳可能早于起手取的 performance.now()，
      // dt ≤ 0 时位移恒为 0，若不加守卫会被误判成“到边界”而首帧自停（每次 pointermove 重演）。
      if (safeDt > 0 && viewStartMs === before) {
        stopAutoPan()
        return
      }
      autoPanHandle = window.requestAnimationFrame(step)
    }
    autoPanHandle = window.requestAnimationFrame(step)
  }

  const maybeFit = (): void => {
    if (!needsFit || viewportWidthPx <= 0 || durationMs <= 0) return
    needsFit = false
    applyView(0, fitPixelsPerMs(durationMs, viewportWidthPx))
  }

  const syncViewportSize = (): void => {
    viewportWidthPx = viewportEl === null ? 0 : viewportEl.clientWidth
  }

  return {
    attachViewport(element) {
      if (viewportEl === element) return
      resizeObserver?.disconnect()
      resizeObserver = null
      viewportEl = element
      if (element === null) {
        syncViewportSize()
        commit()
        return
      }
      resizeObserver = new ResizeObserver(() => {
        syncViewportSize()
        maybeFit()
        commit()
      })
      resizeObserver.observe(element)
      syncViewportSize()
      maybeFit()
      commit()
    },

    setDuration(next) {
      const value = Math.max(0, next)
      if (value === durationMs) return
      durationMs = value
      // 时长变了：进行中的滚轮插值 / 边缘自动滚目标可能已越界，直接取消
      stopWheelLerp()
      stopAutoPan()
      // 换了音频就重新铺满，随后用户自己缩放
      needsFit = true
      minPixelsPerMs = viewportWidthPx > 0 && durationMs > 0 ? fitPixelsPerMs(durationMs, viewportWidthPx) : minPixelsPerMs
      maybeFit()
      commit()
    },

    getSnapshot: () => snapshot,
    getFrame: () => frame,
    getViewportSize: () => ({ widthPx: viewportWidthPx }),

    subscribe(listener) {
      snapshotListeners.add(listener)
      return () => snapshotListeners.delete(listener)
    },

    subscribeFrame(listener) {
      frameListeners.add(listener)
      return () => frameListeners.delete(listener)
    },

    invalidate: scheduleFrame,

    panByPixels(dxPx) {
      // 手势打断：跟随动画 / 滚轮插值 / 边缘自动滚一律立即停在当前位置
      stopFollowAnimation()
      stopWheelLerp()
      stopAutoPan()
      applyView(viewStartMs + dxPx / pixelsPerMs, pixelsPerMs)
    },

    panByWheel(deltaPx) {
      // 滚轮自带阻尼，与边缘自动滚互斥（单点写死，别两处各写）
      stopAutoPan()
      if (wheelHandle === null) {
        // 手势首帧：打断跟随动画，从当前视口就地起步
        stopFollowAnimation()
        // 滚轮全程屏蔽跟随（收敛或取消时于 stopWheelLerp 解除）
        wheelSuspendsFollow = true
        wheelTargetStartMs = viewStartMs
        wheelCurrentStartMs = viewStartMs
        startWheelLerp()
      }
      // 累积目标位移（夹进合法范围，滚到两端自然停住）
      wheelTargetStartMs = clampStartMs(wheelTargetStartMs + deltaPx / pixelsPerMs)
    },

    setWheelSettleHandler(handler) {
      wheelSettleHandler = handler
    },

    startAutoPan(velocityPxPerSecond) {
      // 边缘自动滚独占平移：停跟随动画与滚轮插值
      stopFollowAnimation()
      stopWheelLerp()
      startAutoPanLoop(velocityPxPerSecond)
    },

    stopAutoPan,

    zoomAt(anchorXPx, factor) {
      stopFollowAnimation()
      stopWheelLerp()
      stopAutoPan()
      const anchorTimeMs = xToTime(anchorXPx, { startMs: viewStartMs, pixelsPerMs })
      const nextPixelsPerMs = clampPixelsPerMs(pixelsPerMs * factor, minPixelsPerMs)
      if (nextPixelsPerMs === pixelsPerMs) return
      applyView(anchorTimeMs - anchorXPx / nextPixelsPerMs, nextPixelsPerMs)
    },

    zoomToFit() {
      stopFollowAnimation()
      stopWheelLerp()
      stopAutoPan()
      needsFit = false
      if (viewportWidthPx <= 0 || durationMs <= 0) return
      applyView(0, fitPixelsPerMs(durationMs, viewportWidthPx))
    },

    followPlayhead(timeMs) {
      if (viewportWidthPx <= 0) return
      // 跟随暂停 / 拖块挂起 / 滚轮屏蔽 / 动画或边缘自动滚进行中，一律不推动视口
      if (followPaused || followSuspended || wheelSuspendsFollow || animation !== null || autoPanHandle !== null) return
      const x = timeToX(timeMs, { startMs: viewStartMs, pixelsPerMs })
      // 视口左侧安全区内，无需跟随
      if (x >= 0 && x <= viewportWidthPx * followRatiosFor(viewportWidthPx).trigger) return
      const targetStartMs = followTargetStartMs(timeMs)
      // 播放头已在屏幕外：直接跳（不加动画）
      if (x < 0 || x > viewportWidthPx) {
        applyView(targetStartMs, pixelsPerMs)
        return
      }
      // 屏内越过触发点：平滑推进
      startFollowAnimation(targetStartMs)
    },

    cancelFollowAnimation() {
      stopFollowAnimation()
    },

    suspendFollow() {
      stopFollowAnimation()
      followSuspended = true
    },

    clearFollowSuspension() {
      followSuspended = false
    },

    resumeFollow(mode, timeMs) {
      stopFollowAnimation()
      followSuspended = false
      if (mode === 'pause') {
        followPaused = true
        return
      }
      // snap：立即拉回（屏内带动画 / 屏外直接跳）
      followPaused = false
      if (viewportWidthPx <= 0) return
      const x = timeToX(timeMs, { startMs: viewStartMs, pixelsPerMs })
      if (x >= 0 && x <= viewportWidthPx * followRatiosFor(viewportWidthPx).trigger) return
      const targetStartMs = followTargetStartMs(timeMs)
      if (x < 0 || x > viewportWidthPx) {
        applyView(targetStartMs, pixelsPerMs)
        return
      }
      startFollowAnimation(targetStartMs)
    },

    setFollowPaused(paused) {
      followPaused = paused
      if (paused) stopFollowAnimation()
    },

    snapViewToPlayhead(timeMs) {
      // 归位 = 拉回 + 恢复跟随
      followPaused = false
      followSuspended = false
      if (viewportWidthPx <= 0) return
      startFollowAnimation(followTargetStartMs(timeMs))
    },

    destroy() {
      stopFollowAnimation()
      stopWheelLerp()
      stopAutoPan()
      resizeObserver?.disconnect()
      resizeObserver = null
      viewportEl = null
      if (frameHandle !== null) {
        window.cancelAnimationFrame(frameHandle)
        frameHandle = null
      }
      snapshotListeners.clear()
      frameListeners.clear()
    },
  }
}

/**
 * 当前挂载中的内核实例（模块级桥接）。
 *
 * 缩放按钮在 `OperationPanel` 里，而内核实例由 `TimelineStrip` 私有持有（无 Context），
 * 两者是兄弟组件。为此由 {@link useTimelineViewportKernel} 在挂载 / 卸载时登记 / 注销，
 * 供 {@link zoomActiveTimeline} 跨组件调用。时间轴未挂载（如桌面端布局）时为 `null`。
 */
let activeKernel: TimelineViewportKernel | null = null

/**
 * 以当前播放头为锚点缩放时间轴（供外部按钮调用）。
 *
 * 锚点取播放头，保证缩放时"用户正在看的位置"不跑掉；越出视口则夹紧到边缘。
 *
 * 注意：视口左边缘取 `getFrame().view.startMs`，**不是**快照里的 `windowStartMs` ——
 * 后者是渲染窗口起点（视口左右各外扩一整屏，见 `OVERSCAN_RATIO`），
 * 用它换算会把锚点整体右移一个屏宽、恒被夹到右边缘。
 *
 * @param factor 缩放倍率：>1 放大（每毫秒像素变多），<1 缩小
 */
export function zoomActiveTimeline(factor: number): void {
  const kernel = activeKernel
  if (kernel === null) return
  const { view } = kernel.getFrame()
  const playheadMs = useEditorStore.getState().playback.playheadMs
  const viewportWidthPx = kernel.getSnapshot().viewportWidthPx
  const rawXPx = (playheadMs - view.startMs) * view.pixelsPerMs
  const anchorXPx = Math.min(viewportWidthPx, Math.max(0, rawXPx))
  kernel.zoomAt(anchorXPx, factor)
}

/**
 * 创建并持有内核实例（组件卸载时释放）。
 *
 * @returns 内核实例，整个生命周期内引用稳定
 */
export function useTimelineViewportKernel(): TimelineViewportKernel {
  const [kernel] = useState(createTimelineViewportKernel)
  useEffect(() => {
    activeKernel = kernel
    return () => {
      // 只清自己登记的那一份，避免并发挂载时把别人的实例抹掉
      if (activeKernel === kernel) activeKernel = null
      kernel.destroy()
    }
  }, [kernel])
  return kernel
}

/**
 * 订阅内核快照。
 *
 * @param kernel 内核
 * @returns 当前快照
 */
export function useTimelineSnapshot(kernel: TimelineViewportKernel): TimelineSnapshot {
  const subscribe = useCallback((listener: () => void) => kernel.subscribe(listener), [kernel])
  const getSnapshot = useCallback(() => kernel.getSnapshot(), [kernel])
  return useSyncExternalStore(subscribe, getSnapshot)
}

/**
 * 取得绑定到视口元素的 ref 回调。
 *
 * @param kernel 内核
 * @returns 传给 `ref` 的稳定回调
 */
export function useViewportRef(kernel: TimelineViewportKernel): (element: HTMLElement | null) => void {
  return useCallback((element: HTMLElement | null) => kernel.attachViewport(element), [kernel])
}

/**
 * 订阅每帧回调。
 *
 * @param kernel 内核
 * @param listener 帧回调
 */
export function useTimelineFrame(kernel: TimelineViewportKernel, listener: TimelineFrameListener): void {
  useEffect(() => kernel.subscribeFrame(listener), [kernel, listener])
}
