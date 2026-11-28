import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { getReplayedLineTimes, getReplayedWordTime } from '@core'
import { useAdapters } from '../context/AdapterContext'
import { useEditorStore } from '../stores/editorStore'
import { useSettingsStore } from '../stores/settingsStore'
import { showToast } from '../stores/toastStore'
import { pauseAudioOnGesture } from '../utils/editorCommands'
import { AnalysisTrack } from './AnalysisTrack'
import { HorizontalScrollbar } from './Scrollbar'
import { LyricTrack } from './LyricTrack'
import { PlayheadLayer } from './PlayheadLayer'
import { PlayheadOffscreenHint } from './PlayheadOffscreenHint'
import { TimeRuler } from './TimeRuler'
import { WaveformLayer } from './WaveformLayer'
import { DRAG_THRESHOLD_PX, WHEEL_MULTIPLIER } from './constants'
import { useTimelineViewportKernel, useViewportRef } from './useTimelineViewport'
import { TimelineViewportContext } from './viewportContext'

/** 最小量程下限：仅作极短 / 空内容时的兜底，避免时间轴塌成一条线。 */
const MIN_DURATION_MS = 5_000

/** 时间轴尾部留白：让最后一个时间戳不至于贴死在右边界。 */
const DURATION_TAIL_MS = 5_000

/** 滚轮缩放灵敏度：`factor = exp(-deltaY × ZOOM_SPEED)`。 */
const ZOOM_SPEED = 0.0015

/**
 * 时间轴条 —— 波形 / 刻度 / 歌词块的唯一装配点，也是"同生共死"的宿主。
 *
 * ## 图层划分（架构文档 §6.1）
 * 自上而下：刻度尺 → 分析轨 → 波形 → 歌词轨道；播放头是**独立贯穿层**，
 * 叠在整条之上。所有图层都从同一个内核取当前帧，谁也不许自己算时间。
 *
 * ## 为什么尺寸由内核测量
 * 视口宽度决定了"一屏能看多少毫秒"，因此宽度必须喂给内核，
 * 由它统一换算并广播。这里只把根元素交给 `attachViewport`。
 *
 * ## 交互入口
 * - 滚轮：`ctrl/meta` → 以指针为锚点缩放；其余一律 → 横向平移；
 * - 播放进度：订阅音频 tick，只 `invalidate()` 触发重绘，播放中才推动视口跟随。
 */
export function TimelineStrip() {
  const adapters = useAdapters()
  const kernel = useTimelineViewportKernel()
  const attachViewport = useViewportRef(kernel)

  const rootRef = useRef<HTMLDivElement | null>(null)
  const lines = useEditorStore((state) => state.document.lines)
  const replay = useEditorStore((state) => state.replay)
  const audioDurationMs = useEditorStore((state) => state.audioAsset?.durationMs ?? 0)

  // ref 只记录根元素（滚轮监听等消费者依赖它）；内核绑定改由 layout effect 负责，
  // 让 ResizeObserver 的生命周期归 effect 所有 —— 否则 StrictMode 双调用 effect 时
  // destroy() 会拆掉 ref 回调里建的 observer，而 ref 回调不会重挂，观测者永久死亡。
  const setRootRef = useCallback((element: HTMLDivElement | null) => {
    rootRef.current = element
  }, [])

  useLayoutEffect(() => {
    attachViewport(rootRef.current)
    return () => attachViewport(null)
  }, [attachViewport])

  // 时长 = 音频时长与全部时间戳（含字级）的最大值，再留一段尾巴
  const durationMs = useMemo(() => {
    let maxTimeMs = 0
    for (const line of lines) {
      for (const timeMs of getReplayedLineTimes(replay, line.id)) {
        if (timeMs > maxTimeMs) maxTimeMs = timeMs
      }
      for (let index = 0; index < line.wordTimestamps.length; index += 1) {
        const wordMs = getReplayedWordTime(replay, line.id, index)
        if (wordMs !== null && wordMs > maxTimeMs) maxTimeMs = wordMs
      }
    }
    return Math.max(audioDurationMs, maxTimeMs, MIN_DURATION_MS) + DURATION_TAIL_MS
  }, [lines, replay, audioDurationMs])

  useEffect(() => {
    kernel.setDuration(durationMs)
  }, [kernel, durationMs])

  useEffect(() => {
    const element = rootRef.current
    if (element === null) return

    const handleWheel = (event: WheelEvent): void => {
      // 拦下默认行为：否则 ctrl+wheel 会缩放整个页面
      event.preventDefault()
      if (event.ctrlKey || event.metaKey) {
        const rect = element.getBoundingClientRect()
        kernel.zoomAt(event.clientX - rect.left, Math.exp(-event.deltaY * ZOOM_SPEED))
        return
      }
      // 其余滚轮一律横向平移：Shift + 滚轮时浏览器会把纵向滚转成 deltaX，
      // 普通滚轮的纵向分量也直接当作平移，保证"滚轮永远是横向移动"。
      const settings = useSettingsStore.getState().settings
      const playing = useEditorStore.getState().playback.isPlaying
      // A 模式（snap）+ 播放中 + 未开"平移暂停音频"：滚完会被 snap 拉回播放头，
      // 等于撤销用户刚做的滚动，此时直接禁止平移并提示（不 pan、不 suspend）。
      if (settings.followResumeMode === 'snap' && !settings.pauseAudioOnPan && playing) {
        showToast('跟随播放中，无法手动平移视口。可暂停音频，或改用「不拉回」模式。')
        return
      }
      // 平移手势起始：按设置真暂停音频；B 模式下手动平移即进入暂停跟随态；
      // 滚轮期间屏蔽跟随由内核自持（panByWheel 首帧起、收敛/取消止），
      // 不再走全局 suspendFollow —— 否则 ctrl+滚轮缩放打断收敛会让挂起永久卡死。
      pauseAudioOnGesture(adapters, settings.pauseAudioOnPan)
      if (settings.followResumeMode === 'pause') kernel.setFollowPaused(true)
      kernel.panByWheel((event.deltaX !== 0 ? event.deltaX : event.deltaY) * WHEEL_MULTIPLIER)
    }

    element.addEventListener('wheel', handleWheel, { passive: false })
    return () => element.removeEventListener('wheel', handleWheel)
  }, [adapters, kernel])

  // 滚轮收敛（视口停下）后按口径恢复跟随：handler 内一律 getState()，不闭包捕获。
  useEffect(() => {
    kernel.setWheelSettleHandler(() => {
      const settings = useSettingsStore.getState().settings
      const playing = useEditorStore.getState().playback.isPlaying
      // 仅当手势结束时仍在播放才拉回；否则只解除挂起（视口留在原地）
      if (settings.followResumeMode === 'snap' && playing) {
        kernel.resumeFollow('snap', adapters.audio.getCurrentTimeMs())
      } else {
        kernel.clearFollowSuspension()
      }
    })
    return () => kernel.setWheelSettleHandler(null)
  }, [adapters, kernel])

  // 触屏手势（pinch 缩放 / 单指平移）：桌面鼠标路径完全不走这里。
  // 监听挂在根容器的捕获阶段 —— 歌词块与播放头热区会 stopPropagation，
  // 只有捕获阶段才能同时看到全部手指、又不干扰它们自己的手势。
  useEffect(() => {
    const element = rootRef.current
    if (element === null) return

    const pointers = new Map<number, { x: number; y: number }>()
    let firstIsLyricBlock = false
    let firstInScrollbar = false
    let pan: {
      pointerId: number
      startX: number
      startY: number
      startScrollPx: number
      active: boolean
    } | null = null
    let pinch: { ids: [number, number]; lastDist: number } | null = null
    /** 本次手势是否已挂起跟随（只有真开始拖动 / 缩放才挂起，轻点不挂起）。 */
    let suspended = false
    /** 本次手势是否发生过位移（决定松手后是否 snap 拉回）。 */
    let moved = false

    const scrollPx = (): number => {
      const view = kernel.getFrame().view
      return view.startMs * view.pixelsPerMs
    }

    /** 与滚动条 `beginPanGesture` 同口径：按设置真暂停音频 + B 模式进入暂停跟随。 */
    const beginGesture = (): void => {
      const settings = useSettingsStore.getState().settings
      pauseAudioOnGesture(adapters, settings.pauseAudioOnPan)
      if (settings.followResumeMode === 'pause') kernel.setFollowPaused(true)
      kernel.suspendFollow()
      suspended = true
    }

    /** 松手收尾：与 `Scrollbar.tsx` 拇指抬手逐字一致。 */
    const restoreFollow = (): void => {
      if (!suspended) return
      suspended = false
      const settings = useSettingsStore.getState().settings
      const playing = useEditorStore.getState().playback.isPlaying
      if (moved && settings.followResumeMode === 'snap' && playing) {
        kernel.resumeFollow('snap', adapters.audio.getCurrentTimeMs())
      } else {
        kernel.clearFollowSuspension()
      }
    }

    const release = (pointerId: number): void => {
      if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId)
    }

    const resetPointers = (): void => {
      pointers.clear()
      pan = null
      pinch = null
      firstIsLyricBlock = false
      firstInScrollbar = false
    }

    const handlePointerDown = (event: PointerEvent): void => {
      if (event.pointerType !== 'touch') return
      const target = event.target instanceof Element ? event.target : null
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

      if (pointers.size === 1) {
        firstIsLyricBlock = target !== null && target.closest('[data-lyric-block]') !== null
        firstInScrollbar = target !== null && target.closest('[data-timeline-scrollbar]') !== null
        const inWaveform =
          target !== null &&
          target.closest('[data-waveform-layer]') !== null &&
          target.closest('[data-wave-empty]') === null &&
          target.closest('button') === null
        if (inWaveform) {
          pan = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            startScrollPx: scrollPx(),
            active: false,
          }
          element.setPointerCapture(event.pointerId)
        }
        return
      }

      if (pointers.size !== 2 || firstIsLyricBlock || firstInScrollbar) return
      // 第二根手指落下：单指平移候选升级为 pinch，先放弃平移（跟随保持挂起）
      if (pan !== null) {
        release(pan.pointerId)
        pan = null
      }
      const ids = [...pointers.keys()] as [number, number]
      const [idA, idB] = ids
      const a = pointers.get(idA)
      const b = pointers.get(idB)
      if (a === undefined || b === undefined) return
      pinch = { ids, lastDist: Math.hypot(a.x - b.x, a.y - b.y) }
      beginGesture()
      moved = true
      element.setPointerCapture(idA)
      element.setPointerCapture(idB)
    }

    const handlePointerMove = (event: PointerEvent): void => {
      if (event.pointerType !== 'touch' || !pointers.has(event.pointerId)) return
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

      if (pinch !== null && (event.pointerId === pinch.ids[0] || event.pointerId === pinch.ids[1])) {
        const a = pointers.get(pinch.ids[0])
        const b = pointers.get(pinch.ids[1])
        if (a === undefined || b === undefined) return
        const distance = Math.hypot(a.x - b.x, a.y - b.y)
        if (distance <= 0 || pinch.lastDist <= 0) return
        // 单帧夹 [0.5, 2]：防丢帧 / 双指瞬时错位造成跳变
        const factor = Math.min(2, Math.max(0.5, distance / pinch.lastDist))
        pinch.lastDist = distance
        const rect = element.getBoundingClientRect()
        kernel.zoomAt((a.x + b.x) / 2 - rect.left, factor)
        kernel.invalidate()
        return
      }

      if (pan === null || pan.pointerId !== event.pointerId) return
      const dx = event.clientX - pan.startX
      const dy = event.clientY - pan.startY
      if (!pan.active) {
        if (Math.abs(dx) < DRAG_THRESHOLD_PX) return
        // 轴锁：纵向为主则不平移（页面本身不可滚，直接放弃本次手势）
        if (Math.abs(dy) > Math.abs(dx)) {
          release(pan.pointerId)
          pan = null
          return
        }
        pan.active = true
        beginGesture()
        moved = true
      }
      kernel.panByPixels(pan.startScrollPx + dx - scrollPx())
    }

    const handlePointerEnd = (event: PointerEvent): void => {
      if (event.pointerType !== 'touch' || !pointers.has(event.pointerId)) return
      pointers.delete(event.pointerId)
      release(event.pointerId)

      if (pinch !== null && (event.pointerId === pinch.ids[0] || event.pointerId === pinch.ids[1])) {
        pinch = null
      } else if (pan !== null && pan.pointerId === event.pointerId) {
        pan = null
      }

      if (pointers.size === 0) {
        restoreFollow()
        moved = false
        resetPointers()
      }
    }

    element.addEventListener('pointerdown', handlePointerDown, true)
    element.addEventListener('pointermove', handlePointerMove, true)
    element.addEventListener('pointerup', handlePointerEnd, true)
    element.addEventListener('pointercancel', handlePointerEnd, true)
    return () => {
      element.removeEventListener('pointerdown', handlePointerDown, true)
      element.removeEventListener('pointermove', handlePointerMove, true)
      element.removeEventListener('pointerup', handlePointerEnd, true)
      element.removeEventListener('pointercancel', handlePointerEnd, true)
    }
  }, [adapters, kernel])

  // 播放进度：音频时钟是唯一基准，这里只负责让内核重绘，播放中顺带推动视口
  useEffect(() => {
    return adapters.audio.onTick((timeMs) => {
      kernel.invalidate()
      if (useEditorStore.getState().playback.isPlaying) kernel.followPlayhead(timeMs)
    })
  }, [adapters, kernel])

  const contextValue = useMemo(() => ({ kernel, durationMs }), [kernel, durationMs])

  return (
    <TimelineViewportContext.Provider value={contextValue}>
      {/*
        根容器即布局里的"左上卡片"：`flex-[1.4]` 与下方歌词块的 `flex-1`
        按约 1.4 : 1 分割左侧主区域高度（约 58% / 42%）。
      */}
      <div
        ref={setRootRef}
        data-timeline-strip
        className="flex min-h-0 min-w-0 flex-[1.4] touch-none flex-col overflow-hidden rounded-lg border border-divider bg-panel/50"
      >
        {/*
          图层容器：横向滚动由内核 + 自绘滚动条负责，因此这里**不能**出现
          原生滚动条。`overflow-y: hidden` 保证纵向永不溢出，`overflow-x: auto`
          只是兜底（所有图层的宽度都跟随视口，正常不会产生原生横向滚动），
          并且禁止换行，避免内容被挤成多行。
        */}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <TimeRuler />
          <AnalysisTrack />
          <WaveformLayer />
          <LyricTrack />
          <PlayheadLayer />
          <PlayheadOffscreenHint />
        </div>
        <HorizontalScrollbar />
      </div>
    </TimelineViewportContext.Provider>
  )
}
