import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

/** 可见高度不足该比例（相对屏高）即判定为「下滑关闭」。 */
const CLOSE_VISIBLE_RATIO = 0.1
/** 固定低档：面板顶落在 70% 屏高（即面板高度 30vh）。 */
const LOW_TOP_RATIO = 0.7
/** 读不到波形层时，中档回退为「面板顶落在 45% 屏高」。 */
const FALLBACK_MID_TOP_RATIO = 0.45

interface BottomSheetProps {
  /** 是否展开 */
  open: boolean
  /** 请求关闭（点「收起」/ 下滑超阈值） */
  onClose: () => void
  /**
   * 内容区改为撑满且不滚（`flex min-h-0 flex-1 flex-col`，无内边距），
   * 由内容自己成为滚动容器。用于整块面板（如日志面板）。
   * 默认 `false`：保留原有 `p-4` + `overflow-y-auto`。
   */
  fill?: boolean
  /**
   * 打开时默认吸附档：`'mid'` = 时间轴卡片底边（原有行为），
   * `'full'` = 全展开（位移 0）。只影响开档，不动档位算法。
   */
  defaultStop?: 'mid' | 'full'
  /** 抽屉内容 */
  children: ReactNode
}

/** 面板未位移时的基准顶与高度，档位偏移都以它为参照。 */
interface SheetGeometry {
  baseTop: number
  height: number
}

/**
 * 读取面板几何 + 计算三个吸附档位偏移（升序）。
 *
 * 档位固定为三个、**不做间距合并**：
 * 1. `0` —— 80vh 全展开；
 * 2. `midOffset` —— 时间轴卡片底边（露出波形 + 歌词拖动轨），读不到时回退 45% 屏高；
 * 3. `viewportH * 0.7 - baseTop` —— 面板高度固定 30vh。
 *
 * 排序后顺序可能随实际布局变化（卡片底边靠下时第 2 档会排到第 3 档之后），这是允许的。
 * `midOffset`（卡片底边档）单独返回，供「打开时默认吸附」使用——排序后无法按位置取回。
 */
function buildStops(
  geometry: SheetGeometry,
  viewportH: number,
  cardBottom: number | null,
): { stops: number[]; midOffset: number } {
  const midOffset = Math.max(
    0,
    cardBottom === null
      ? viewportH * FALLBACK_MID_TOP_RATIO - geometry.baseTop
      : cardBottom - geometry.baseTop,
  )
  const lowOffset = Math.max(0, viewportH * LOW_TOP_RATIO - geometry.baseTop)
  return { stops: [0, midOffset, lowOffset].sort((a, b) => a - b), midOffset }
}

/** 纯函数：吸附到距离当前位移最近的档位。 */
function nearestStop(stops: number[], offsetY: number): number {
  return stops.reduce(
    (best, stop) => (Math.abs(stop - offsetY) < Math.abs(best - offsetY) ? stop : best),
    stops[0],
  )
}

/**
 * 底部工具栏顶边到视口底的距离；抽屉底边贴工具栏顶边，两者不再重叠。
 * 读不到工具栏（桌面端 / 未渲染）时返回 0，退化为贴屏幕底。
 */
function toolbarInset(): number {
  const bar = document.querySelector('[data-mobile-toolbar]')
  if (bar === null) return 0
  return Math.max(0, window.innerHeight - bar.getBoundingClientRect().top)
}

/**
 * 实测面板几何 + 时间轴卡片底边，返回新的几何与档位。
 *
 * 面板挂在槽位内（`absolute bottom-0` + `h-[80vh]`），槽位底边压在工具栏顶边上，
 * 位移 0 时的基准顶可直接由「可用屏高 − 面板高」推出。刻意不用 `rect.top` 测量：
 * `inset` 是 state，测量发生时 DOM 可能还停在旧值上（layout effect 内 setState 尚未重渲染）。
 * 屏幕高度基准同样扣掉 `inset`，档位才会落在工具栏上方的可用区域内。
 */
function measureSheet(
  panel: HTMLDivElement | null,
  inset: number,
): { geometry: SheetGeometry; stops: number[]; midOffset: number } | null {
  if (panel === null) return null
  const height = panel.getBoundingClientRect().height
  const availableH = window.innerHeight - inset
  const geometry: SheetGeometry = { baseTop: availableH - height, height }
  const card = document.querySelector('[data-timeline-strip]')
  const cardBottom = card === null ? null : card.getBoundingClientRect().bottom
  const { stops, midOffset } = buildStops(geometry, availableH, cardBottom)
  return { geometry, stops, midOffset }
}

/**
 * 移动端底部抽屉。
 *
 * - **挂载**：`createPortal` 到 `document.body`，避免被布局容器的 `overflow` 裁剪；
 * - **无遮罩**：面板只覆盖自身矩形，上方未覆盖区域不拦截点击，
 *   用户可以直接操作背后的时间轴与波形（这正是本轮去遮罩的目的）；
 * - **手势**：只在顶部把手上响应指针拖拽，向下跟手（`transition: none`）；
 *   松手后吸附到三个档位之一，可见高度不足 10vh 则直接关闭；
 * - **打开时默认档**：吸附到「时间轴卡片底边」档（面板顶贴卡片底边），读不到卡片回退 45% 屏高；
 * - **收起按钮**：把手右侧的「收起 ▾」是把手**兄弟节点**，不会冒泡进拖拽逻辑。
 */
export function BottomSheet({
  open,
  onClose,
  fill = false,
  defaultStop = 'mid',
  children,
}: BottomSheetProps) {
  /** 当前向下位移（像素）；吸附后停在档位上，未拖动时为 0 */
  const [dragY, setDragY] = useState(0)
  /** 抽屉底边让出的高度（= 底部工具栏高度）；由工具栏实测，取不到为 0 */
  const [bottomInset, setBottomInset] = useState(0)
  /** 拖动中：关掉 transition 让面板严格跟手 */
  const [dragging, setDragging] = useState(false)
  const startYRef = useRef(0)
  /** 按下瞬间面板已有的位移（可能是上次吸附的档位），拖拽在其基础上累加 */
  const startOffsetRef = useRef(0)
  /** `dragY` 的镜像：测量基准顶时需要读当前位移，但事件回调里 state 可能滞后 */
  const dragYRef = useRef(0)
  const panelRef = useRef<HTMLDivElement | null>(null)
  /** 把手区容器：高度要从可见高度里扣掉，`data-sheet-body` 才能恰好填满可见区 */
  const headerRef = useRef<HTMLDivElement | null>(null)
  /** 把手区实测高度；测量前按 44 兜底（把手 30 + 收起按钮余量） */
  const [headerHeight, setHeaderHeight] = useState(0)
  const geometryRef = useRef<SheetGeometry>({ baseTop: 0, height: 0 })
  const stopsRef = useRef<number[]>([0])

  const applyDrag = (value: number): void => {
    dragYRef.current = value
    setDragY(value)
  }

  // 每次重新打开都重新测量档位（视口 / 布局可能已变化），并按 `defaultStop`
  // 吸附到「全展开」或「时间轴卡片底边」那一档；读不到卡片时用 measureSheet
  // 已算好的 45% 屏高回退档。
  // 用 layout effect：面板以 0 位移挂载后立即改到默认档，避免先闪一下全展开。
  useLayoutEffect(() => {
    if (!open) return
    const inset = toolbarInset()
    setBottomInset(inset)
    const measured = measureSheet(panelRef.current, inset)
    if (measured !== null) {
      geometryRef.current = measured.geometry
      stopsRef.current = measured.stops
      applyDrag(defaultStop === 'full' ? 0 : measured.midOffset)
    }
  }, [open, defaultStop])

  // 把手高度会随字体 / 安全区微变，用 ResizeObserver 跟住；测量前用 44 兜底。
  useLayoutEffect(() => {
    if (!open) return
    const header = headerRef.current
    if (header === null) return
    const sync = (): void => setHeaderHeight(header.offsetHeight)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(header)
    return () => observer.disconnect()
  }, [open])

  if (!open) return null

  // 滚动区只占「当前可见的那一段」：面板高固定 80vh，下滑只是 translateY，
  // 若 body 仍按 flex-1 撑满 80vh − 把手，低档位下最后几项会落在屏幕外，
  // 滚动条比例也与可见区不符。这里按 dragY 实时收缩 body 高度（拖动中同样跟手）。
  // 测量前 geometry 为 0，用 0.8 * innerHeight 兜底。
  const panelH = geometryRef.current.height || window.innerHeight * 0.8
  const headerH = headerHeight > 0 ? headerHeight : 44
  const visibleH = Math.max(0, panelH - dragY)
  const bodyH = Math.max(0, Math.round(visibleH - headerH))

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    startYRef.current = event.clientY
    startOffsetRef.current = dragYRef.current
    // 每次按下重测：时间轴卡片底边会随分析轨 / 歌词块高度变化；
    // 同时重算工具栏让位（旋转 / 工具栏高度变化）
    const inset = toolbarInset()
    setBottomInset(inset)
    const measured = measureSheet(panelRef.current, inset)
    if (measured !== null) {
      geometryRef.current = measured.geometry
      stopsRef.current = measured.stops
    }
    setDragging(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!dragging) return
    // 增量可为负（向上回拖），只有「总位移」才夹到 0，避免从非 0 档位向上拖时卡死
    applyDrag(Math.max(0, startOffsetRef.current + event.clientY - startYRef.current))
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!dragging) return
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    // 位移要在「按下时的档位」上累加，否则从吸附位继续拖会突然跳回顶部
    const offsetY = Math.max(0, startOffsetRef.current + event.clientY - startYRef.current)
    const { height } = geometryRef.current
    // 可见高度 = 面板高度 - 位移；不足可用区（屏高 − 工具栏让位）的 10% 视为「拖没了」，直接关闭
    const visibleHeight = height - offsetY
    if (visibleHeight < (window.innerHeight - bottomInset) * CLOSE_VISIBLE_RATIO) {
      applyDrag(0)
      onClose()
      return
    }
    applyDrag(nearestStop(stopsRef.current, offsetY))
  }

  return createPortal(
    // 槽位：底边压在工具栏顶边上，`overflow-hidden` 把下滑超出可用区的部分裁掉，
    // 面板因此沿工具栏上沿消失，而不是穿进工具栏与屏幕底。
    // 槽位本身 `pointer-events-none`，不拦截上方时间轴 / 波形的点击；只有面板自己接收事件。
    <div
      data-sheet-slot
      className="pointer-events-none fixed inset-x-0 top-0 z-50 overflow-hidden"
      style={{ bottom: bottomInset }}
    >
      <div
        ref={panelRef}
        data-sheet-panel
        role="dialog"
        aria-modal="true"
        className="pointer-events-auto absolute inset-x-0 bottom-0 flex h-[80vh] flex-col rounded-t-2xl bg-panel"
        style={{
          transform: `translateY(${dragY}px)`,
          transition: dragging ? 'none' : 'transform 200ms ease-out',
        }}
      >
        <div ref={headerRef} className="relative shrink-0">
          <div
            data-sheet-handle
            className="flex cursor-grab touch-none justify-center pb-1 pt-3 active:cursor-grabbing"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <div className="h-1.5 w-12 rounded-full bg-neutral-600" />
          </div>
          {/* 没有遮罩后，必须提供一个显式的收起入口；放在把手外层，避免拖拽冒泡 */}
          <button
            type="button"
            data-sheet-collapse
            onClick={onClose}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-neutral-500 hover:text-neutral-300"
          >
            收起 ▾
          </button>
        </div>
        <div
          data-sheet-body
          className={fill ? 'flex min-h-0 flex-none flex-col' : 'flex-none overflow-y-auto px-3 pb-3'}
          style={{ height: bodyH }}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body,
  )
}
