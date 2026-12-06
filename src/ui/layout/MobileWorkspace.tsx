import { useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { LyricBlockPanel } from '../components/LyricBlockPanel'
import { OperationPanel } from '../components/OperationPanel'
import { TimelineStrip } from '../timeline/TimelineStrip'
import { MobilePlaybackBar } from './MobilePlaybackBar'
import { MobileToolbar } from './MobileToolbar'
import { Prompter } from './Prompter'
import type { MobilePage } from './MobileToolbar'

/** 画布占比的持久化键：只存比例，旋转 / 改窗口后按比例自然保持。 */
const RATIO_KEY = 'lrc.mobile.canvasRatio'
/** 画布默认占工作区高度一半。 */
const DEFAULT_RATIO = 0.5
/** 画布最少占比：再低波形就挤没了。 */
const MIN_RATIO = 0.35
/** 画布最多占比：给下半部留出至少 30% 的可用高度（分割线与 gap 另算）。 */
const MAX_RATIO = 0.7

/** 拖动期间按下的起点快照；`extras` = 分割线高度 + 两段 gap。 */
interface DragSnapshot {
  startY: number
  startTopPx: number
  sectionH: number
  extras: number
}

/** 横滑手势快照：`axis` 在首次超过阈值时锁定方向，避免与纵向滚动打架。 */
interface SwipeSnapshot {
  startX: number
  startY: number
  axis: 'x' | 'y' | null
  pointerId: number
}

const clampRatio = (value: number): number => Math.min(MAX_RATIO, Math.max(MIN_RATIO, value))

/** 读取上次保存的画布占比：解析失败 / 越界一律回退默认值。 */
function readStoredRatio(): number {
  try {
    const raw = window.localStorage.getItem(RATIO_KEY)
    if (raw === null) return DEFAULT_RATIO
    const parsed = Number.parseFloat(raw)
    return Number.isFinite(parsed) ? clampRatio(parsed) : DEFAULT_RATIO
  } catch {
    return DEFAULT_RATIO
  }
}

/**
 * 窄屏工作区：画布常驻 + 可拖分割线 + 下半部横滑双页 + 三键底栏。
 *
 * ## 结构
 * ```
 * 画布（TimelineStrip，高度 = ratio）
 * ├ 分割线（热区 12px、可视线 2px、两端内缩 12px）
 * └ 下半部 pager（横向 translateX 切页）
 *     页0 歌词：PlaybackBar + LyricBlockPanel
 *     页1 操作：OperationPanel（常驻 DOM，不再走抽屉）
 * 底栏：日志 | 歌词 | 操作
 * ```
 *
 * ## 比例而不是像素
 * 分割线只改 `ratio`（0.35–0.7），上区用内联 `flex-basis` 百分比锁死。
 * 旋转 / 地址栏收起后无需 `ResizeObserver` 也能保持占比；
 * `pointerup` 时写入 localStorage，下次进入沿用上次的手感。
 *
 * ## 页 1 常驻
 * 两页都在 DOM 里，非当前页加 `aria-hidden="true"` + `pointer-events-none`，
 * 因此 `[data-operation-panel]` 的 DOM 契约在任意页都成立（BT / BV 依赖）。
 */
export function MobileWorkspace() {
  const [ratio, setRatio] = useState(readStoredRatio)
  const [isDragging, setIsDragging] = useState(false)
  const [page, setPage] = useState<MobilePage>('lyrics')
  const [dragPx, setDragPx] = useState(0)
  const sectionRef = useRef<HTMLElement | null>(null)
  const dragRef = useRef<DragSnapshot>({ startY: 0, startTopPx: 0, sectionH: 0, extras: 0 })
  const swipeRef = useRef<SwipeSnapshot | null>(null)

  const persistRatio = (value: number): void => {
    try {
      window.localStorage.setItem(RATIO_KEY, String(value))
    } catch {
      // 存储不可用（隐私模式 / 配额满）时静默降级，不影响拖拽本身
    }
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const section = sectionRef.current
    const top = section?.querySelector<HTMLElement>('[data-column-top]') ?? null
    if (section === null || top === null) return
    event.preventDefault()
    // 捕获指针：手指拖出分割线后 move / up 仍然回到这里，不会落到画布或页面上
    event.currentTarget.setPointerCapture(event.pointerId)
    const rowGap = Number.parseFloat(getComputedStyle(section).rowGap) || 0
    const splitterH =
      section.querySelector('[data-column-splitter]')?.getBoundingClientRect().height ?? 0
    dragRef.current = {
      startY: event.clientY,
      startTopPx: top.getBoundingClientRect().height,
      sectionH: section.clientHeight,
      // 分割线自身高度 + 上下两段 gap 都不参与「上下两区」的高度分配
      extras: splitterH + rowGap * 2,
    }
    setIsDragging(true)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!isDragging) return
    const { startY, startTopPx, sectionH, extras } = dragRef.current
    if (sectionH <= 0) return
    const rawTop = startTopPx + (event.clientY - startY)
    const minH = sectionH * MIN_RATIO
    // 上限要减去 extras，才能保证下半部仍然拿到 30% 的可用高度
    const maxH = sectionH * MAX_RATIO - extras
    const clampedTop = Math.max(minH, Math.min(maxH, rawTop))
    setRatio(clampedTop / sectionH)
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setIsDragging(false)
    persistRatio(ratio)
  }

  const handlePagerPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    // 鼠标只认左键；触摸 / 笔直接进入跟踪
    if (event.pointerType === 'mouse' && event.button !== 0) return
    swipeRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      axis: null,
      pointerId: event.pointerId,
    }
  }

  const handlePagerPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const swipe = swipeRef.current
    if (swipe === null || swipe.pointerId !== event.pointerId) return
    const dx = event.clientX - swipe.startX
    const dy = event.clientY - swipe.startY
    if (swipe.axis === null) {
      // 方向锁：横向位移先过 8px 且压过纵向才算横滑，否则让给页内纵向滚动
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        swipe.axis = 'x'
        event.currentTarget.setPointerCapture(event.pointerId)
      } else if (Math.abs(dy) > 8) {
        swipe.axis = 'y'
        return
      } else {
        return
      }
    }
    if (swipe.axis !== 'x') return
    setDragPx(dx)
  }

  const handlePagerPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const swipe = swipeRef.current
    if (swipe === null || swipe.pointerId !== event.pointerId) return
    swipeRef.current = null
    if (swipe.axis !== 'x') {
      setDragPx(0)
      return
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const pageWidth = event.currentTarget.clientWidth || 1
    const dx = event.clientX - swipe.startX
    const threshold = Math.max(60, pageWidth * 0.25)
    if (Math.abs(dx) > threshold) {
      setPage(dx < 0 ? 'op' : 'lyrics')
    }
    setDragPx(0)
  }

  const pageIndex = page === 'op' ? 1 : 0

  return (
    <section
      ref={sectionRef}
      data-mobile-workspace
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-1"
    >
      {/* 画布常驻：高度按 ratio 百分比锁定 */}
      <div
        data-column-top
        className="flex min-h-0 flex-col"
        style={{ flex: `0 0 ${ratio * 100}%` }}
      >
        <TimelineStrip />
      </div>

      {/* 分割线：12px 热区（h-3）、2px 可视线、两端内缩 12px（px-3） */}
      <div
        data-column-splitter
        role="separator"
        aria-orientation="horizontal"
        aria-label="调整画布高度"
        className="flex h-3 shrink-0 cursor-row-resize touch-none select-none items-center justify-center px-3"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          className={`h-0.5 flex-1 rounded-full transition-colors ${
            isDragging ? 'bg-accent' : 'bg-divider'
          }`}
        />
      </div>

      {/* 下半部横滑 pager：两页常驻，靠 translateX 切页 */}
      <div
        data-mobile-pager
        className="relative min-h-0 flex-1 touch-pan-y overflow-hidden"
        onPointerDown={handlePagerPointerDown}
        onPointerMove={handlePagerPointerMove}
        onPointerUp={handlePagerPointerUp}
        onPointerCancel={handlePagerPointerUp}
      >
        <div
          className={`flex h-full ${
            dragPx === 0 ? 'transition-transform duration-200 ease-out' : ''
          }`}
          style={{ transform: `translateX(calc(${-pageIndex * 100}% + ${dragPx}px))` }}
        >
          <section
            data-mobile-page="lyrics"
            aria-hidden={page !== 'lyrics'}
            className={`flex h-full w-full min-h-0 shrink-0 flex-col bg-panel ${
              page === 'lyrics' ? '' : 'pointer-events-none'
            }`}
          >
            <MobilePlaybackBar />
            <LyricBlockPanel flat />
          </section>

          {/* 页 1 接受内部滚动：面板内容高于可用区时纵向滚动，不裁切 */}
          <section
            data-mobile-page="op"
            aria-hidden={page !== 'op'}
            className={`flex h-full w-full min-h-0 shrink-0 flex-col overflow-y-auto bg-panel ${
              page === 'op' ? '' : 'pointer-events-none'
            }`}
          >
            {/* 提词区固定在页顶，不随下方操作区滚动 */}
            <Prompter />
            <OperationPanel />
          </section>
        </div>
      </div>

      <MobileToolbar page={page} onPageChange={setPage} />
    </section>
  )
}
