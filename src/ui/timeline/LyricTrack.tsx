import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { getReplayedLineTimes, getReplayedWordTime } from '@core'
import {
  DEFAULT_BLOCK_MS,
  DRAG_MIN_DELTA_MS,
  DRAG_THRESHOLD_PX,
  GRID_SNAP_BUFFER_PX,
  LABEL_MIN_GAP_PX,
  LYRIC_ROW_COUNT,
  LYRIC_ROW_HEIGHT_PX,
  LYRIC_TRACK_HEIGHT_PX,
  WORD_CARD_PIXELS_PER_MS,
} from './constants'
import { LyricBlock, type SelectModifiers } from './LyricBlock'
import { edgePanSpeed } from './edgePan'
import { layoutWordChips, stackWordChipWidths, type WordChipBox } from './blockLayout'
import { deriveDisplayChips } from './displayChips'
import { resolveVirtualLineStarts, resolveWordVirtualTimes } from './virtualTime'
import { layoutRows, type RowLayoutItem } from './rowLayout'
import { measureLineWidths } from './textMeasure'
import { formatMiniTime, formatTimecode } from '../utils/format'
import { seekPlayhead } from '../utils/editorCommands'
import {
  beginTimePreview,
  beginTimePreviewFor,
  endTimePreview,
  updateTimePreview,
  updateTimePreviewAbsolute,
} from '../utils/timePreview'
import { adaptiveGridMs } from './timeMap'
import {
  lineIsMovable,
  selectVisibleLines,
  selectWordCursor,
  setWordSelection,
  useEditorStore,
} from '../stores/editorStore'
import { useSettingsStore } from '../stores/settingsStore'
import { showToast } from '../stores/toastStore'
import { MajorChangeDialog, type MajorChangeLine } from '../components/MajorChangeDialog'
import { useAdapters } from '../context/AdapterContext'
import { useTimelineFrame, useTimelineSnapshot, type TimelineFrame } from './useTimelineViewport'
import { useTimelineViewportContext } from './viewportContext'

import { nextGreater, snapOffsetPx, type SnapResult } from './trackSnap'
import type { DragMode, DragSession, LaidOutRow, PendingMajorChange, RowModel } from './trackTypes'

/** 拖块贴边自动滚的启动延迟：避免快速拖到边缘就松手时误触发平移。 */
const EDGE_PAN_DWELL_MS = 100

/** 空字下标集合的稳定引用：非活动行不参与多选，避免每次渲染新建数组。 */
const EMPTY_WORD_INDICES: readonly number[] = []

/**
 * 歌词块轨道（架构文档 §6.1 第三层）。
 *
 * ## 剪映式单行时间轴
 * 所有歌词块沿**时间横向排列**，纵向只用 2 行做视觉避让：
 * 时间上挤在一起的两个块分居两行，互不遮挡；行数固定为
 * {@link LYRIC_ROW_COUNT}，因此轨道高度写死为 {@link LYRIC_TRACK_HEIGHT_PX}，
 * 再多歌词也不会把轨道撑高、更不需要纵向滚动。
 *
 * ## 定位：平面 + 平移
 * 块自己用 `left = startMs × pixelsPerMs` 钉在时间平面上，**滚动时不重算**；
 * 整条平面用一个 `translate3d` 整体平移。这样横向平移不触发 React 重渲染，
 * 只有"缩放 / 换窗口"才会。
 *
 * ## 横向虚拟滚动
 * 只渲染渲染窗口（含 overscan）内的块，与波形共用同一个窗口，行数上万也不影响帧率。
 */
export function LyricTrack() {
  const { kernel } = useTimelineViewportContext()
  const snapshot = useTimelineSnapshot(kernel)
  const document = useEditorStore((state) => state.document)
  const replay = useEditorStore((state) => state.replay)
  // 可见行 = 文档行剔除被删行 + 文本覆盖；订阅两个稳定引用再派生，避免无限重渲染
  const lines = useMemo(() => selectVisibleLines(document, replay), [document, replay])
  const activeLineId = useEditorStore((state) => state.selection.activeLineId)
  // 订阅 lineIds 原始引用，Set 派生放 useMemo（selector 里新建 Set 会无限重渲染）
  const selectedLineIds = useEditorStore((state) => state.selection.lineIds)
  const selectedLineIdSet = useMemo(() => new Set(selectedLineIds), [selectedLineIds])
  const selectLine = useEditorStore((state) => state.selectLine)
  const toggleLineSelection = useEditorStore((state) => state.toggleLineSelection)
  const selectLineRange = useEditorStore((state) => state.selectLineRange)
  const clearLineSelection = useEditorStore((state) => state.clearLineSelection)
  /** 字级游标：只读派生（游标属于当前活动行），视觉高亮与空格打轴共用同一份状态 */
  const wordCursor = useEditorStore(selectWordCursor)
  /** 同一行内多选的字下标集合（仅活动行有效；空数组 = 非多选态） */
  const selectedWordIndices = useEditorStore((state) => state.selection.wordIndices)
  const setWordCursor = useEditorStore((state) => state.setWordCursor)
  const selectWordAt = useEditorStore((state) => state.selectWordAt)
  const placeVirtualLineTime = useEditorStore((state) => state.placeVirtualLineTime)
  const setLineStartWithPush = useEditorStore((state) => state.setLineStartWithPush)
  const moveLinesByOffset = useEditorStore((state) => state.moveLinesByOffset)
  const nudgeWordsByOffset = useEditorStore((state) => state.nudgeWordsByOffset)
  const adapters = useAdapters()

  const planeRef = useRef<HTMLDivElement | null>(null)

  /**
   * 吸附对齐辅助线（单例，平面层内）。拖动命中时命令式显示，
   * 全程只写 inline style，绝不走 React state（拖动中零重渲染是硬约束）。
   */
  const guideRef = useRef<HTMLDivElement | null>(null)
  /**
   * 本次按下是否落在块上。
   *
   * `setPointerCapture` 会把随后的兼容 `click` 的 target 重定向到捕获元素（平面容器），
   * 于是 `click` 里 `event.target` 永远是平面、`closest('[data-lyric-block]')` 恒为 null。
   * 因此"点没点块"必须在按下瞬间（捕获之前）记下来，供 {@link handleTrackClick} 判定。
   */
  const pressedOnBlockRef = useRef(false)

  /**
   * 带修饰键按下时命中的字卡（行 ID + 覆盖的字下标）。
   *
   * 指针捕获会把 pointerup 的 target 重定向到平面容器，字卡命中只能在按下瞬间记下来；
   * 松手时据此先判「字卡 + 修饰键」的 toggle / 范围选，再退到行级分支。
   * 无修饰键时为 `null`（普通点字卡走既有的字级 / 行级语义）。
   */
  const pressedChipRef = useRef<{ lineId: string; indices: number[] } | null>(null)

  /**
   * 虚拟字卡按下待发：虚拟卡不参与拖动与落时间，因此不建拖动会话，
   * 只在松手时按位移是否越阈值决定「是否算一次点击」。
   * 记录按下点与虚拟起点，松手未越阈值才落游标 / seek。
   */
  const virtualPressRef = useRef<{
    pointerId: number
    lineId: string
    indices: number[]
    startClientX: number
    isUntimed: boolean
    startMs: number
  } | null>(null)

  /**
   * 读取播放头当前时间。
   *
   * 与 `PlayheadLayer` 同源（直接读音频时钟），不用 store 里的 `playback.playheadMs` ——
   * 那个值是 10Hz 的读数镜像，最多落后真实播放头 100ms，吸附会落在肉眼可见偏掉的位置。
   * 用函数而不是传值：播放头每帧都在动，而拖动不会触发重渲染，传值只会拿到僵死的快照。
   */
  const getPlayheadMs = useCallback(() => adapters.audio.getCurrentTimeMs(), [adapters])

  const rows = useMemo<RowModel[]>(() => {
    const base = lines.map((line) => {
      const wordTimes = line.wordTimestamps.map((_, index) =>
        getReplayedWordTime(replay, line.id, index),
      )
      return {
        line,
        times: getReplayedLineTimes(replay, line.id),
        wordTimes,
      }
    })

    // 行级起点（含未打轴行的虚拟起点）由纯函数统一解析，算法与搬迁前逐字一致
    const starts = resolveVirtualLineStarts(base)
    // 块宽仍只按「已打轴行的真实起点」找下一块，虚拟起点不参与该口径
    const sortedStarts = base
      .map((item) => (item.times.length > 0 ? item.times[0] : null))
      .filter((value): value is number => value !== null)
      .sort((a, b) => a - b)

    return base.map((item, index) => {
      const startMs = starts[index]
      const isUntimed = item.times.length === 0
      // 字级虚拟时间：真实时间优先，缺项按「行级起点 + i × 200」补齐。
      // 只用于渲染排布 —— wordTimes 仍保持真实值（null 照旧），不写回 / 不进日志 / 导出 / 选择判定。
      const virtualTimes = resolveWordVirtualTimes(startMs, item.wordTimes.length)
      const resolvedWordTimes = item.wordTimes.map((time, wordIndex) => time ?? virtualTimes[wordIndex])
      // 多时间戳时，块的宽度天然就是两个时间戳之间的间隔
      const endMs = isUntimed
        ? startMs + DEFAULT_BLOCK_MS
        : item.times.length >= 2
          ? item.times[1]
          : (nextGreater(sortedStarts, startMs) ?? startMs + DEFAULT_BLOCK_MS)
      return {
        ...item,
        chips: deriveDisplayChips(item.line.wordTimestamps, resolvedWordTimes),
        startMs,
        spanMs: isUntimed ? DEFAULT_BLOCK_MS : Math.max(1, endMs - startMs),
        isUntimed,
      }
    })
  }, [lines, replay])

  // 拖动状态机在 ref 里读最新行模型，避免为它重绑事件（render 期同步最新值即可）
  const rowsRef = useRef<RowModel[]>(rows)
  rowsRef.current = rows

  /**
   * 两阶段排版（见 {@link layoutRows}）：
   * - 第一阶段只用「无下一块」的内容上界占位定行号，首行空位优先，两行都占时选占位右缘更早的一行；
   * - 第二阶段只看同行邻居压缩宽度，并按同行最终几何判定重叠。
   * 测量每行只做一次，结果直接复用给纯函数。
   */
  const laidOut = useMemo<LaidOutRow[]>(() => {
    const isExpanded = snapshot.pixelsPerMs >= WORD_CARD_PIXELS_PER_MS
    /** 与 `measured` 下标对齐的字级 chip 坐标，供最终组装直接取用 */
    const wordChipsByIndex: Array<WordChipBox[] | null> = []
    const measured: RowLayoutItem[] = rows.map((row) => {
      const wordMode = isExpanded && row.chips.length > 0
      const widths = measureLineWidths({
        text: row.line.text,
        translation: row.line.translation,
        timecode: row.times.length > 0 ? formatTimecode(row.times[0]) : '--:--.---',
        extraCount: Math.max(0, row.times.length - 1),
        hasWords: row.line.wordTimestamps.length > 0,
        hasTranslation: Boolean(row.line.translation),
        wordTexts: wordMode ? row.chips.map((chip) => chip.text) : undefined,
        // 虚拟卡只给坐标、不冒充真实时间：测宽与显示同为 `--`，避免布局与文案错位
        wordTimeTexts: wordMode
          ? row.chips.map((chip) =>
              row.wordTimes[chip.indices[0]] === null ? '--' : formatMiniTime(chip.timeMs),
            )
          : undefined,
      })
      // 同时间的连续多字：宽度改为阶梯（左缘仍由 layoutWordChips 按时间算，只换宽度输入）
      const wordChipWidthsPx =
        widths.wordChipWidthsPx && widths.wordChipContentWidthsPx
          ? stackWordChipWidths(
              widths.wordChipWidthsPx,
              widths.wordChipContentWidthsPx,
              row.chips.map((chip) => chip.timeMs),
            )
          : widths.wordChipWidthsPx
      const wordChips =
        wordMode && wordChipWidthsPx !== null
          ? layoutWordChips(
              wordChipWidthsPx,
              row.chips.map((chip) => chip.timeMs),
              row.startMs,
              snapshot.pixelsPerMs,
            )
          : null
      wordChipsByIndex.push(wordChips)
      return {
        startMs: row.startMs,
        bodyWidthPx: widths.bodyWidthPx,
        infoRowWidthPx: widths.infoRowWidthPx,
        translationWidthPx: widths.translationWidthPx,
        wordRowWidthPx: wordMode ? widths.wordRowWidthPx : null,
        mode: wordMode ? 'word' : 'line',
        degradeEnabled: wordMode,
        wordChips,
      }
    })

    const entries = layoutRows(
      measured,
      snapshot.pixelsPerMs,
      snapshot.durationMs,
      LYRIC_ROW_COUNT,
    )

    return rows.map((row, index) => ({
      row,
      rowIndex: entries[index].rowIndex,
      startPx: entries[index].startPx,
      widthPx: entries[index].widthPx,
      endPx: entries[index].endPx,
      overlapsPrev: entries[index].overlapsPrev,
      mode: measured[index].mode ?? 'line',
      wordChips: wordChipsByIndex[index],
      isDegraded: entries[index].isDegraded,
    }))
  }, [rows, snapshot.pixelsPerMs, snapshot.durationMs])

  // 拖动状态机在按下瞬间读最新排版结果（判定 word / 降级），避免为它重绑事件
  const laidOutRef = useRef<LaidOutRow[]>(laidOut)
  laidOutRef.current = laidOut

  // 横向虚拟滚动：只保留与渲染窗口相交的块
  const windowStartPx = snapshot.windowStartMs * snapshot.pixelsPerMs
  const windowEndPx = snapshot.windowEndMs * snapshot.pixelsPerMs
  const visibleRows = laidOut
    .filter((item) => item.endPx > windowStartPx && item.startPx < windowEndPx)
    // 渲染顺序按时间升序：时间靠后的块后绘制、压在上层（同起点由稳定排序保持文档序）
    .sort((a, b) => a.startPx - b.startPx || a.row.startMs - b.row.startMs)

  /** 块点选：Shift 范围选 > Ctrl/Cmd 切换 > 普通单选。 */
  const handleSelectBlock = useCallback(
    (lineId: string, modifiers: SelectModifiers) => {
      if (modifiers.shift) selectLineRange(lineId)
      else if (modifiers.ctrl || modifiers.meta) toggleLineSelection(lineId)
      else selectLine(lineId)
    },
    [selectLine, toggleLineSelection, selectLineRange],
  )

  /**
   * 背景点击：只有点到**非块区域**（时间轴空白）才清空选中。
   * 点块的选择语义在平面层的 pointer 委托里，由 `closest` 排除，不在这里重复处理。
   */
  const handleTrackClick = useCallback(() => {
    // 用按下时的命中记录判定：指针捕获会让 click 的 target 变成平面容器，event.target 不可信
    if (!pressedOnBlockRef.current) {
      // 清空选区会连同字级游标一起派生为 null（点空白 = 退出字级，下次空格回到整行打轴）
      clearLineSelection()
    }
  }, [clearLineSelection])

  /**
   * 轨道层兜底：平面层随横向滚动整体平移后，视口内的空白区域可能落在平面矩形之外
   * （轨道底纹 / 边框），拿不到平面层的 pointerdown，`pressedOnBlockRef` 会沿用上一次
   * 块命中而漏清选中。这里只补记「没点到块」，其余仍由平面层的事件委托处理。
   */
  const handleTrackPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    // 平面层内的按下由 handlePointerDown 精确记录，不在这里覆盖
    if (planeRef.current?.contains(event.target as Node)) return
    pressedOnBlockRef.current = false
  }, [])

  /* ------------------------------------------------------------------ *
   * 拖动状态机（平面层事件委托）
   *
   * 事件统一挂在平面容器上，按 `closest('[data-lyric-block]')` 判定是否点在块上、
   * 用 `data-line-id` 取行 ID，块本身完全不接 pointer 回调。整个过程只有
   * `dragRef` 一个 ref 在动：拖动中**零 store 写入**，位移以命令式 `transform`
   * 写到参与集的块节点上（块不声明 `transform`，React 重渲染不会抹掉）。
   * 松手才提交**一条**日志（多选 `selection-offset` / 单块 `manual-nudge` / 未打轴 `manual-timestamp`）。
   * ------------------------------------------------------------------ */
  const dragRef = useRef<DragSession | null>(null)

  /**
   * 拖块边缘自动滚的补偿量（px）。
   *
   * 视口贴边平移时，块的时间坐标不变、屏幕位置会随平面平移向左滑走；
   * 把「本次拖动已平移的像素」累加进拖动位移，块才会继续跟着指针，
   * move 预览与 up 落点共用同一份补偿（预览 = 落点）。
   */
  const dragPanPxRef = useRef(0)
  /** 最近一次指针横坐标：自动滚 rAF 里按它算贴边速度（指针停住时 move 不再触发）。 */
  const lastPointerXRef = useRef(0)
  const edgePanFrameRef = useRef<number | null>(null)
  const edgePanLastTsRef = useRef(0)
  const edgePanLastStartMsRef = useRef(0)
  /** 指针连续贴边满 {@link EDGE_PAN_DWELL_MS} 才开始平移；离开边缘即清零。 */
  const edgePanDwellStartRef = useRef(0)

  /**
   * 待确认的重大改变。
   *
   * 会话（含 nodes 映射）暂存在 ref 里、另用 state 驱动弹窗开合：
   * 弹窗打开期间不撤临时位移，块就停在吸附落点上，所见即所确认。
   */
  const pendingMajorRef = useRef<PendingMajorChange | null>(null)
  const [majorDialogOpen, setMajorDialogOpen] = useState(false)

  /** 收集参与集在渲染窗口内的块节点（窗口外的成员不渲染，提交后由回放结果补齐位置）。 */
  const collectNodes = (ids: string[]): Map<string, HTMLElement> => {
    const plane = planeRef.current
    const nodes = new Map<string, HTMLElement>()
    if (plane === null) return nodes
    const wanted = new Set(ids)
    for (const el of plane.querySelectorAll<HTMLElement>('[data-lyric-block]')) {
      const id = el.dataset.lineId
      if (id !== undefined && wanted.has(id)) nodes.set(id, el)
    }
    return nodes
  }

  /** 拖动中即时位移：命令式写 `transform`，不走 React。 */
  const moveNodes = (session: DragSession, offsetPx: number): void => {
    for (const el of session.nodes.values()) {
      el.style.transform = `translate3d(${offsetPx}px, 0, 0)`
    }
  }

  /** 显示对齐辅助线：命令式写轨道坐标位移 + inline display，命中时间写入 dataset 供观测。 */
  const showGuide = (snappedMs: number): void => {
    const guide = guideRef.current
    if (guide === null) return
    guide.style.transform = `translate3d(${snappedMs * snapshot.pixelsPerMs}px, 0, 0)`
    guide.dataset.snapMs = String(snappedMs)
    guide.style.display = 'block'
  }

  /** 隐藏对齐辅助线。 */
  const hideGuide = (): void => {
    const guide = guideRef.current
    if (guide === null) return
    guide.style.display = 'none'
    delete guide.dataset.snapMs
  }

  /** 撤销本会话留下的全部命令式样式（transform / 层级 / 光标 / 行首几何）与对齐辅助线。 */
  const clearSessionStyles = (session: DragSession): void => {
    for (const el of session.nodes.values()) {
      el.style.transform = ''
      el.style.zIndex = ''
      el.style.cursor = ''
    }
    if (session.blockedEl !== null) session.blockedEl.style.cursor = ''
    // 字级拖动：被拖字卡的位移 / 层级 / 光标一并撤销（pointerup 与 pointercancel 共用）
    if (session.wordChipEl !== undefined) {
      session.wordChipEl.style.transform = ''
      session.wordChipEl.style.zIndex = ''
      session.wordChipEl.style.cursor = ''
    }
    // 行首拖动：命令式改过声明式几何（left / width），必须按按下时的 inline 值原样还原，
    // 否则「点击 / 未越阈值」不触发 store 写入时 React 不会重写这两项，块会停在拖动位置
    if (session.lineStartOrigin !== undefined) {
      const el = session.nodes.get(session.pressedLineId)
      if (el !== undefined) {
        el.style.left = session.lineStartOrigin.left
        el.style.width = session.lineStartOrigin.width
      }
    }
    if (session.lineStartInner !== undefined && session.lineStartInner !== null) {
      session.lineStartInner.style.transform = ''
    }
    hideGuide()
  }

  /**
   * 网格吸附候选：当前视窗内（含边缘外 `GRID_SNAP_BUFFER_PX` 像素）的刻度值。
   *
   * 档位与刻度尺共用 `LABEL_MIN_GAP_PX`，且用同一 `Math.ceil(from / stepMs) * stepMs`
   * 的起始对齐，保证吸附点与看得见的刻度逐点重合。视窗范围现取自
   * `kernel.getFrame().view`（`snapshot` 不含 `viewStartMs`）。
   */
  const collectGridTimesMs = (): number[] => {
    const view = kernel.getFrame().view
    if (view.pixelsPerMs <= 0) return []
    const stepMs = adaptiveGridMs(view.pixelsPerMs, LABEL_MIN_GAP_PX)
    const bufferMs = GRID_SNAP_BUFFER_PX / view.pixelsPerMs
    const fromMs = view.startMs - bufferMs
    const firstMs = Math.ceil(fromMs / stepMs) * stepMs
    const toMs = view.startMs + kernel.getViewportSize().widthPx / view.pixelsPerMs + bufferMs
    const result: number[] = []
    for (let ms = firstMs; ms <= toMs; ms += stepMs) result.push(ms)
    return result
  }

  /**
   * 吸附候选：按设置拼装成**单一候选数组**（候选等权，取全局最近）。
   *
   * - `snapEnabled` 关闭 → 空数组（一律不吸）；
   * - `snapToPlayhead` → 播放头（每帧现取）；
   * - `snapToLineTimes` → 其他行的时间戳（排除参与集自身的时间值）；
   * - `snapToGrid` → 视窗内刻度值；
   * - 行首拖动 → 额外追加上被拖行自己的字级时间（见 `lineStartLineId`）。
   *
   * @param excludeTimesMs 需排除的参与集自身行级时间
   * @param lineStartLineId 行首拖动时的被拖行 ID；非行首拖动传 `null`
   */
  const collectTargetsMs = (
    excludeTimesMs: number[],
    lineStartLineId: string | null = null,
  ): number[] => {
    const settings = useSettingsStore.getState().settings
    if (!settings.snapEnabled) return []
    const targets: number[] = []
    if (settings.snapToPlayhead) targets.push(getPlayheadMs())
    if (settings.snapToLineTimes) {
      const others = rowsRef.current.flatMap((row) => row.times)
      for (const target of others) {
        if (!excludeTimesMs.some((own) => Math.abs(own - target) < 1e-6)) targets.push(target)
      }
    }
    // 行首拖动追加上「本行字级时间」：拖左缘可精确对齐首字，
    // 且新行首 == 字级时间时推土机判定 `字级 < 行首` 为 false，字级原样保留。
    // 行级时间本身已由 excludeTimesMs 排除，避免"吸到自己"导致拖不动。
    if (lineStartLineId !== null) {
      const row = rowsRef.current.find((item) => item.line.id === lineStartLineId)
      if (row !== undefined) {
        for (const wordMs of row.wordTimes) {
          if (wordMs === null) continue
          if (excludeTimesMs.some((own) => Math.abs(own - wordMs) < 1e-6)) continue
          targets.push(wordMs)
        }
      }
    }
    if (settings.snapToGrid) targets.push(...collectGridTimesMs())
    return targets
  }

  /** 位移 → 吸附结果（move 与 up 共用同一口径）。 */
  const calculateSnapAndOffset = (rawPx: number, session: DragSession): SnapResult =>
    snapOffsetPx(
      rawPx,
      session.pressedStartMs,
      collectTargetsMs(
        session.excludeTimesMs,
        session.mode === 'line-start' ? session.pressedLineId : null,
      ),
      snapshot.pixelsPerMs,
    )

  /** 自动滚 rAF 要复用最新的拖动落点计算，避免闭包拿到旧的排版快照。 */
  const applyDragMoveRef = useRef<(session: DragSession, clientX: number) => void>(() => {})

  /** 停掉拖块边缘自动滚的 rAF 循环（松手 / 取消 / Esc / 异常退出共用）。 */
  const stopEdgePanLoop = (): void => {
    if (edgePanFrameRef.current === null) return
    window.cancelAnimationFrame(edgePanFrameRef.current)
    edgePanFrameRef.current = null
  }

  /**
   * 拖块期间逐帧检查指针是否贴住视口左右边缘：
   * 贴边时按 {@link edgePanSpeed} 平移视口，并把视口**实际**位移补偿进拖动位移
   * （逐帧读 `frame.view.startMs` 的差值，平移被夹住时也不会多补）。
   */
  const startEdgePanLoop = (): void => {
    if (edgePanFrameRef.current !== null) return
    edgePanLastStartMsRef.current = kernel.getFrame().view.startMs
    edgePanLastTsRef.current = performance.now()
    edgePanDwellStartRef.current = 0
    const step = (now: number): void => {
      edgePanFrameRef.current = null
      const session = dragRef.current
      if (session === null || !session.dragging || session.mode === 'word') return
      const view = kernel.getFrame().view
      const pannedPx = (view.startMs - edgePanLastStartMsRef.current) * view.pixelsPerMs
      edgePanLastStartMsRef.current = view.startMs
      if (pannedPx !== 0) dragPanPxRef.current += pannedPx
      const track = planeRef.current?.parentElement
      const widthPx = kernel.getViewportSize().widthPx
      if (track !== undefined && track !== null && widthPx > 0) {
        const rect = track.getBoundingClientRect()
        const dt = Math.max(0, now - edgePanLastTsRef.current)
        const speed = edgePanSpeed(lastPointerXRef.current, rect.left, widthPx)
        // 贴边满 EDGE_PAN_DWELL_MS 才启动：拖到一半恰好松手在边缘时不应触发平移
        if (speed === 0) edgePanDwellStartRef.current = 0
        else if (edgePanDwellStartRef.current === 0) edgePanDwellStartRef.current = now
        const dwelled =
          edgePanDwellStartRef.current !== 0 && now - edgePanDwellStartRef.current >= EDGE_PAN_DWELL_MS
        // px/ms × ms = px；贴边越深越快，中间区域 speed = 0 不滚
        if (speed !== 0 && dt > 0 && dwelled) kernel.panByPixels(speed * dt)
      }
      edgePanLastTsRef.current = now
      // 平移后按「当前指针 + 累计平移」重算落点，保持跟手
      applyDragMoveRef.current(session, lastPointerXRef.current)
      if (dragRef.current === session && session.dragging) {
        edgePanFrameRef.current = window.requestAnimationFrame(step)
      }
    }
    edgePanFrameRef.current = window.requestAnimationFrame(step)
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    // 防御性重置：上一轮若异常退出，辅助线可能还残留
    hideGuide()
    // 只接主键：右键 / 中键不参与拖动
    if (event.button !== 0) return
    // 每次按下都重置边缘自动滚的会话态（补偿量与最近指针位置）
    stopEdgePanLoop()
    dragPanPxRef.current = 0
    lastPointerXRef.current = event.clientX
    pressedChipRef.current = null
    virtualPressRef.current = null
    const blockEl = (event.target as HTMLElement).closest<HTMLElement>('[data-lyric-block]')
    // 先在"捕获之前"记下命中：供 click 时的背景清空判定（见 pressedOnBlockRef）
    pressedOnBlockRef.current = blockEl !== null
    // 点在空白：不建会话，交给 onClick 清空选中
    if (blockEl === null) return
    const pressedLineId = blockEl.dataset.lineId
    if (pressedLineId === undefined) return
    const pressedLayout = laidOutRef.current.find((item) => item.row.line.id === pressedLineId)
    const isDegraded = pressedLayout?.isDegraded === true
    const modifiers: SelectModifiers = {
      ctrl: event.ctrlKey,
      meta: event.metaKey,
      shift: event.shiftKey,
    }
    const hasModifier = modifiers.ctrl || modifiers.meta || modifiers.shift
    // 字级游标联动（与缩放 / 卡片形态无关）：按到放大态字卡 → 游标落在该字。
    // 按行体（缩小态字卡条 / 块内空白）不在这里动游标：否则整行拖动会把游标一并清掉。
    // 行体点击的落点（首字）与无切分行体的清空，统一推迟到 pointerup 的非拖动分支。
    // 有修饰键时不写游标：否则按下就把多选集合打回单字，Ctrl / Shift 的基准被偷掉。
    const chipEl = (event.target as HTMLElement).closest<HTMLElement>('[data-word-chip]')
    const chipIndices =
      chipEl === null
        ? []
        : (chipEl.dataset.chipIndices ?? '')
            .split(',')
            .map((value) => Number.parseInt(value, 10))
            .filter((value) => Number.isInteger(value))
    // 虚拟字卡（`data-chip-virtual="true"`）只有排布坐标、没有真实时间：
    // 不建拖动会话、不升级整块拖动；选中语义与真实卡一致 ——
    // 点它 = 选中该行并落游标（未打轴块同时把播放头按到虚拟起点，只 seek，不写日志）。
    // 按下立即改选区（与真实块一致），游标 / seek 延后到松手：位移越阈值视为拖动，不落游标。
    if (chipEl !== null && chipEl.dataset.chipVirtual === 'true') {
      event.preventDefault()
      if (hasModifier) {
        applyChipModifierClick(pressedLineId, chipIndices, modifiers)
        if (pressedLayout?.row.isUntimed === true) {
          seekPlayhead(adapters, pressedLayout.row.startMs)
        }
        return
      }
      handleSelectBlock(pressedLineId, modifiers)
      virtualPressRef.current = {
        pointerId: event.pointerId,
        lineId: pressedLineId,
        indices: chipIndices,
        startClientX: event.clientX,
        isUntimed: pressedLayout?.row.isUntimed === true,
        startMs: pressedLayout?.row.startMs ?? 0,
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    // 多选组命中必须在写游标**之前**判定：`setWordCursor` 会把集合打回单字
    const selectionBeforePress = useEditorStore.getState().selection
    const pressedGroupIndices =
      selectionBeforePress.wordIndices.length > 1 &&
      selectionBeforePress.activeLineId === pressedLineId &&
      chipIndices.some((index) => selectionBeforePress.wordIndices.includes(index))
        ? [...selectionBeforePress.wordIndices]
        : null
    if (chipEl !== null && pressedLayout?.mode === 'word' && !isDegraded && chipIndices.length > 0) {
      if (hasModifier) {
        // 命中信息只在按下瞬间可信（捕获后 target 变平面容器），留给 pointerup 分派
        pressedChipRef.current = { lineId: pressedLineId, indices: chipIndices }
      } else if (pressedGroupIndices === null && activeLineId === pressedLineId) {
        // 按下只做「本行已经是活动行」的即时反馈；跨行落点延后到松手。
        // 按在多选组内时不写游标：否则集合被收成单字、整组拖动失效。
        setWordCursor(pressedLineId, chipIndices[0])
      }
    }
    // 拦住默认行为，避免拖动时选中文字
    event.preventDefault()

    // 行首拖动（推土机）：命中块左缘 4px 热区，且该行只有一个行级时间戳。
    // 只改行首时间、不动字级；拖动中零 store 写入，松手才落一条 absolute 日志。
    const lineStartHandle = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-line-start-handle]',
    )
    if (lineStartHandle !== null && pressedLayout !== undefined && pressedLayout.row.times.length === 1) {
      // 按块即挂起跟随（与其它拖动同口径）：拖动期间视口不动，否则拖不准
      kernel.cancelFollowAnimation()
      kernel.suspendFollow()
      dragRef.current = {
        pointerId: event.pointerId,
        pressedLineId,
        startClientX: event.clientX,
        mode: 'line-start',
        dragging: false,
        modifiers,
        pressedStartMs: pressedLayout.row.startMs,
        minStartMs: pressedLayout.row.startMs,
        pressedIsUntimed: false,
        moveLineIds: [pressedLineId],
        excludeTimesMs: pressedLayout.row.times,
        // 只动本块：nodes 仍收本块，供 clearSessionStyles 统一收口
        nodes: new Map([[pressedLineId, blockEl]]),
        blockedEl: null,
        followSuspended: true,
        pressedWidthPx: pressedLayout.widthPx,
        lineStartOrigin: { left: blockEl.style.left, width: blockEl.style.width },
        lineStartInner: blockEl.querySelector<HTMLElement>('[data-word-inner]'),
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }

    // 放大态按到字卡：进入字级拖动（不参与行级选中与整行平移）。
    // 虚拟字卡已在上面提前退还；这里仍按 `data-chip-time-ms` 判空作防御性兜底。
    // 有修饰键时一律走点击分支（Ctrl toggle / Shift 范围选），不建拖动会话。
    if (chipEl !== null && pressedLayout?.mode === 'word' && !isDegraded && !hasModifier) {
      const chipTimeMs = chipEl.dataset.chipTimeMs ?? ''
      if (chipTimeMs !== '') {
        if (chipIndices.length > 0) {
          // 按到多选集合内的卡 → 拖整组；否则只拖这张卡（覆盖的字下标）
          const wordIndices = pressedGroupIndices ?? chipIndices
          // 组内各卡当前时间的最小值：零点边界按整组最左者算
          let wordMinStartMs = Number.POSITIVE_INFINITY
          for (const index of wordIndices) {
            const wordMs = pressedLayout.row.wordTimes[index]
            if (wordMs !== null && wordMs !== undefined) {
              wordMinStartMs = Math.min(wordMinStartMs, wordMs)
            }
          }
          // 复用块拖动的 nodes 通道（key 前缀 word: 与行 ID 命名空间隔离）：
          // 组内每张卡都跟手，clearSessionStyles 也能统一清干净
          const wordNodes = new Map<string, HTMLElement>()
          for (const el of blockEl.querySelectorAll<HTMLElement>('[data-word-chip]')) {
            const covered = (el.dataset.chipIndices ?? '')
              .split(',')
              .map((value) => Number.parseInt(value, 10))
              .filter((value) => Number.isInteger(value))
            for (const index of covered) {
              if (wordIndices.includes(index)) wordNodes.set(`word:${index}`, el)
            }
          }
          dragRef.current = {
            pointerId: event.pointerId,
            pressedLineId,
            startClientX: event.clientX,
            mode: 'word',
            dragging: false,
            modifiers,
            pressedStartMs: 0,
            minStartMs: wordMinStartMs,
            pressedIsUntimed: false,
            moveLineIds: [pressedLineId],
            excludeTimesMs: [],
            nodes: wordNodes,
            blockedEl: null,
            followSuspended: false,
            wordLineId: pressedLineId,
            wordIndices,
            wordChipEl: chipEl,
          }
          event.currentTarget.setPointerCapture(event.pointerId)
          return
        }
      }
    }

    // 有修饰键：只记「点击待发」，不建拖动会话
    if (modifiers.ctrl || modifiers.meta || modifiers.shift) {
      dragRef.current = {
        pointerId: event.pointerId,
        pressedLineId,
        startClientX: event.clientX,
        mode: 'click',
        dragging: false,
        modifiers,
        pressedStartMs: 0,
        minStartMs: Number.POSITIVE_INFINITY,
        pressedIsUntimed: false,
        moveLineIds: [pressedLineId],
        excludeTimesMs: [],
        nodes: new Map(),
        blockedEl: null,
        followSuspended: false,
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      // 降级块整块即把手：按下即把辅助线钉在块左缘，松手再隐藏
      if (isDegraded && pressedLayout !== undefined) {
        showGuide(pressedLayout.row.startMs)
      }
      return
    }

    const state = useEditorStore.getState()
    // 无修饰键且被按块不在选中集：立即归位为单选（让它成为唯一选中，后续才谈得上整组拖动）
    if (!state.selection.lineIds.includes(pressedLineId)) state.selectLine(pressedLineId)
    const selected = useEditorStore.getState().selection.lineIds

    const pressedRow = rowsRef.current.find((row) => row.line.id === pressedLineId)

    let mode: DragMode
    if (selected.length >= 2) {
      // 集合级判定（二.9）：≥2 行即"整组拖动"，须全组可平移。
      // 可平移定义统一见 lineIsMovable（未删 且 已打轴，双条件显式）；
      // 与 nudgeSelection 入口、moveLinesByOffset 内层过滤共用同一口径。
      // 含不可平移行（未打轴 / 已删）→ 整组 not-allowed（零位移、零日志、不写选区）。
      const allMovable = selected.every((id) => lineIsMovable(state.replay, id))
      mode = allMovable ? 'multi' : 'blocked'
    } else {
      mode = 'single'
    }

    const moveLineIds = mode === 'multi' ? selected : [pressedLineId]
    const memberRows = rowsRef.current.filter((row) => moveLineIds.includes(row.line.id))
    const excludeTimesMs = memberRows.flatMap((row) => row.times)
    // 整组最早时间：无时间的成员行忽略；全组都未打轴时保持无约束
    let memberMinStartMs = Number.POSITIVE_INFINITY
    for (const row of memberRows) {
      const first = row.times[0]
      if (first !== undefined) memberMinStartMs = Math.min(memberMinStartMs, first)
    }

    // 按块即挂起跟随（无条件）：拖动期间视口不动，否则拖不准
    kernel.cancelFollowAnimation()
    kernel.suspendFollow()

    const session: DragSession = {
      pointerId: event.pointerId,
      pressedLineId,
      startClientX: event.clientX,
      mode,
      dragging: false,
      modifiers,
      pressedStartMs: pressedRow?.startMs ?? 0,
      minStartMs: memberMinStartMs,
      pressedIsUntimed: pressedRow?.isUntimed ?? false,
      moveLineIds,
      excludeTimesMs,
      nodes: mode === 'blocked' ? new Map() : collectNodes(moveLineIds),
      blockedEl: mode === 'blocked' ? blockEl : null,
      followSuspended: true,
    }
    if (mode === 'blocked') blockEl.style.cursor = 'not-allowed'
    dragRef.current = session
    // 捕获指针：拖动中指针移出块也照样收到 move / up
    event.currentTarget.setPointerCapture(event.pointerId)
    // 降级块整块即把手：按下即把辅助线钉在块左缘（被阻止的拖动不显示）
    if (mode !== 'blocked' && isDegraded && pressedLayout !== undefined) {
      showGuide(pressedLayout.row.startMs)
    }
  }

  /**
   * 按指针横坐标重算拖动落点（pointermove 与边缘自动滚 rAF 共用）。
   * `dragPanPxRef` 补偿自动滚造成的视口位移，保证块始终跟着指针。
   */
  const applyDragMove = (session: DragSession, clientX: number): void => {
    // 早于 0 点的位移一律夹住：块 / 字卡贴住 0 点，吸附也不会把落点拉到负数
    const sessionMinDx = -session.minStartMs * snapshot.pixelsPerMs
    const rawPx = Math.max(
      clientX - session.startClientX + dragPanPxRef.current,
      sessionMinDx,
    )
    // 行首拖动：块左缘跟随指针、宽度反向补偿，内层 word 容器反向位移把字卡钉在屏上。
    // 位移夹到「时间 ≥ 0」的下界；几何与辅助线一律用吸附后的 offsetPx（预览 = 落点）。
    if (session.mode === 'line-start') {
      const minDx = -session.pressedStartMs * snapshot.pixelsPerMs
      const dx = Math.max(rawPx, minDx)
      if (!session.dragging) {
        if (Math.abs(dx) < DRAG_THRESHOLD_PX) return
        session.dragging = true
        // 真正进入拖动：开始实时改写块内 / 列表时间码（只写 DOM，不触发渲染）
        beginTimePreview(session.moveLineIds)
        startEdgePanLoop()
      }
      const { offsetPx, snappedMs } = calculateSnapAndOffset(dx, session)
      const el = session.nodes.get(session.pressedLineId)
      if (el !== undefined) {
        el.style.left = `${session.pressedStartMs * snapshot.pixelsPerMs + offsetPx}px`
        const baseWidth = session.pressedWidthPx ?? el.getBoundingClientRect().width
        el.style.width = `${Math.max(0, baseWidth - offsetPx)}px`
      }
      if (session.lineStartInner !== undefined && session.lineStartInner !== null) {
        session.lineStartInner.style.transform = `translate3d(${-offsetPx}px, 0, 0)`
      }
      showGuide(snappedMs ?? session.pressedStartMs + offsetPx / snapshot.pixelsPerMs)
      // 预览 = 落点：块头 / 列表显示新行首；字卡被「抬到新起点」——在新起点之前的才前移。
      // 同一 scope 里既有 timecode（块头、列表）也有 mini（字卡），按格式分别求值。
      const targetStartMs =
        snappedMs ?? session.pressedStartMs + Math.round(offsetPx / snapshot.pixelsPerMs)
      updateTimePreviewAbsolute((baseMs, format) =>
        format === 'mini' ? Math.max(baseMs, targetStartMs) : targetStartMs,
      )
      return
    }
    // 字级拖动：组内每张卡一起跟手；不吸附、不参与行级位移
    if (session.mode === 'word') {
      if (!session.dragging) {
        if (Math.abs(rawPx) <= DRAG_THRESHOLD_PX) return
        session.dragging = true
        // 预览 = 组内各卡的时间文本（非组首卡没有时间 span，收集为空即无预览）
        const spans: HTMLElement[] = []
        const seen = new Set<HTMLElement>()
        for (const el of session.nodes.values()) {
          if (seen.has(el)) continue
          seen.add(el)
          const span = el.querySelector<HTMLElement>('[data-preview-time]')
          if (span !== null) spans.push(span)
        }
        beginTimePreviewFor(spans)
        for (const el of session.nodes.values()) {
          el.style.zIndex = '10'
          el.style.cursor = 'grabbing'
        }
      }
      for (const el of session.nodes.values()) {
        el.style.transform = `translate3d(${rawPx}px, 0, 0)`
      }
      updateTimePreview(Math.max(Math.round(rawPx / snapshot.pixelsPerMs), -session.minStartMs))
      return
    }
    if (!session.dragging) {
      // 只看水平位移：纵向抖动不算拖动；阈值内不进入拖动、不写任何样式
      if (Math.abs(rawPx) < DRAG_THRESHOLD_PX) return
      session.dragging = true
      if (session.mode === 'blocked') return // 被阻止：只记「已拖动」，不产生视觉位移
      // 真正进入拖动：开始实时改写块内 / 列表时间码（只写 DOM，不触发渲染）
      beginTimePreview(session.moveLineIds)
      // 进入拖动态：抬升层级 + grabbing 光标
      for (const el of session.nodes.values()) {
        el.style.zIndex = '10'
        el.style.cursor = 'grabbing'
      }
      startEdgePanLoop()
    }
    if (session.mode === 'blocked') return
    const { offsetPx, snappedMs } = calculateSnapAndOffset(rawPx, session)
    moveNodes(session, offsetPx)
    updateTimePreview(
      snappedMs === null
        ? Math.round(offsetPx / snapshot.pixelsPerMs)
        : Math.round(snappedMs - session.pressedStartMs),
    )
    if (snappedMs === null) hideGuide()
    else showGuide(snappedMs)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const session = dragRef.current
    if (session === null || session.pointerId !== event.pointerId) return
    // 修饰键点击不参与拖动
    if (session.mode === 'click') return
    // 记录最近指针位置：指针贴边停住不动时，自动滚 rAF 仍要按它算速度
    lastPointerXRef.current = event.clientX
    applyDragMove(session, event.clientX)
  }
  applyDragMoveRef.current = applyDragMove

  /**
   * 松手 / 取消时按设置恢复跟随。
   *
   * - 真正拖动过（已越阈值）：
   *   A「立刻拉回」仅在**播放中**才 snap 拉回（与滚轮收敛、滚动条松手同口径）；
   *   暂停时只清挂起、视口原地不动，否则会把视口强行拉到播放头 20% 处。
   *   B「进入跟随暂停」保持原语义，不移动视口。
   * - 只是点击（未越阈值）：仅解除挂起、不动跟随状态，
   *   否则 B 模式下"点选一个块"也会把跟随停掉。
   */
  const restoreFollowAfterDrag = (session: DragSession): void => {
    if (!session.followSuspended) return
    session.followSuspended = false
    if (!session.dragging) {
      kernel.clearFollowSuspension()
      return
    }
    const settings = useSettingsStore.getState().settings
    const playing = useEditorStore.getState().playback.isPlaying
    if (settings.followResumeMode === 'pause') {
      kernel.resumeFollow('pause', adapters.audio.getCurrentTimeMs())
    } else if (playing) {
      kernel.resumeFollow('snap', adapters.audio.getCurrentTimeMs())
    } else {
      kernel.clearFollowSuspension()
    }
  }

  /**
   * 单块拖动提交后，把选中推进到「下一可见行」。
   *
   * 拖动开始时 `selectLine` 已选中被拖行（见 pointerdown），提交后重新取
   * **提交后**的 document / replay 派生可见行，取被拖行的下一行；若被拖行是
   * 末行、或已不在可见行里（例如整组被删），则清空选区（三字段全清）。
   * 仅单块提交支路调用：多选提交与多选确认路径不动选区。
   */
  const selectNextVisibleLineAfterCommit = (pressedLineId: string): void => {
    const state = useEditorStore.getState()
    const visible = selectVisibleLines(state.document, state.replay)
    const index = visible.findIndex((line) => line.id === pressedLineId)
    const next = index >= 0 ? visible[index + 1] : undefined
    if (next !== undefined) selectLine(next.id)
    else clearLineSelection()
  }

  /**
   * 修饰键点击字卡：Ctrl/Cmd 在同一行内 toggle，Shift 从游标到目标闭区间。
   *
   * 跨行（或 Shift 时游标不在本行）视为普通单选：选区收敛到该行该字。
   * 集合被减空时只清字级游标、保留行选区（Esc 口径的同一不变量）。
   */
  const applyChipModifierClick = (
    lineId: string,
    chipIndices: number[],
    modifiers: SelectModifiers,
  ): void => {
    const state = useEditorStore.getState()
    if (modifiers.shift) {
      const cursor = state.wordCursor
      if (cursor === null || cursor.lineId !== lineId) {
        selectLine(lineId)
        setWordCursor(lineId, chipIndices[0])
        return
      }
      const target = chipIndices[0]
      const from = Math.min(cursor.wordIndex, target)
      const to = Math.max(cursor.wordIndex, target)
      const range: number[] = []
      for (let index = from; index <= to; index += 1) range.push(index)
      setWordSelection(lineId, range)
      return
    }
    // Ctrl / Cmd：跨行视为普通单选，同行才做集合 toggle
    if (state.selection.activeLineId !== lineId) {
      selectLine(lineId)
      setWordCursor(lineId, chipIndices[0])
      return
    }
    const current = state.selection.wordIndices
    const allSelected = chipIndices.every((index) => current.includes(index))
    const next = allSelected
      ? current.filter((index) => !chipIndices.includes(index))
      : [...new Set([...current, ...chipIndices])].sort((a, b) => a - b)
    if (next.length === 0) {
      setWordCursor(null)
      return
    }
    setWordSelection(lineId, next)
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    // 虚拟字卡：未建拖动会话，松手先于会话判空处理 —— 未越阈值才算点击
    const virtualHit = virtualPressRef.current
    if (virtualHit !== null && virtualHit.pointerId === event.pointerId) {
      virtualPressRef.current = null
      if (Math.abs(event.clientX - virtualHit.startClientX) < DRAG_THRESHOLD_PX) {
        if (virtualHit.indices.length > 0) {
          setWordCursor(virtualHit.lineId, virtualHit.indices[0])
        }
        if (virtualHit.isUntimed) seekPlayhead(adapters, virtualHit.startMs)
      }
      return
    }
    const session = dragRef.current
    if (session === null || session.pointerId !== event.pointerId) return
    dragRef.current = null
    stopEdgePanLoop()
    // 显式收口：multi + confirm 分支不走 clearSessionStyles，须在此先隐藏辅助线
    hideGuide()
    restoreFollowAfterDrag(session)

    // 字级拖动：未越阈值当点击（选中该行）；越阈值则换算毫秒后提交字级平移
    if (session.mode === 'word') {
      if (!session.dragging) {
        clearSessionStyles(session)
        endTimePreview(true)
        // 先补选区：选中会按行级重新派生游标（落首字）
        handleSelectBlock(session.pressedLineId, session.modifiers)
        // 再把游标钉回被点的字卡（仅当活动行仍是本行；Ctrl 减选后活动行已不在本行，不钉）
        if (
          session.wordIndices !== undefined &&
          session.wordIndices.length > 0 &&
          useEditorStore.getState().selection.activeLineId === session.pressedLineId
        ) {
          setWordCursor(session.pressedLineId, session.wordIndices[0])
        }
        return
      }
      const rawPx = Math.max(
        event.clientX - session.startClientX,
        -session.minStartMs * snapshot.pixelsPerMs,
      )
      // 提交兜底再夹一次，防吸附 / 取整越过 0 点
      const deltaMs = Math.max(
        Math.round(rawPx / snapshot.pixelsPerMs),
        -session.minStartMs,
      )
      clearSessionStyles(session)
      const wordLineId = session.wordLineId
      const wordIndices = session.wordIndices
      const submitted = Math.abs(deltaMs) >= DRAG_MIN_DELTA_MS
      // 提交后真值交给 store 重渲染；未提交（|Δ|<10ms）必须复原，否则文本停在预览值
      endTimePreview(!(submitted && wordLineId !== undefined && wordIndices !== undefined))
      if (submitted && wordLineId !== undefined && wordIndices !== undefined) {
        nudgeWordsByOffset(wordLineId, wordIndices, deltaMs)
      }
      // 活动行跟随被拖行（夹到 0 / 未越阈值也跟）：字卡落点统一走选区单源。
      // 拖的是整组时保留多选集合，单卡才收敛成单字游标。
      if (session.wordLineId !== undefined && session.wordIndices !== undefined) {
        if (session.wordIndices.length > 1) {
          setWordSelection(session.wordLineId, session.wordIndices)
        } else {
          selectWordAt(session.wordLineId, session.wordIndices[0])
        }
      }
      return
    }

    // 行首拖动：落一条 absolute，同时写行级与被越过的字级（推土机）。
    // 位移夹到「时间 ≥ 0」；落点取吸附结果（与 move 预览同口径），|Δ| < 10 视为点击。
    if (session.mode === 'line-start') {
      const minDx = -session.pressedStartMs * snapshot.pixelsPerMs
      const rawDx = Math.max(
        event.clientX - session.startClientX + dragPanPxRef.current,
        minDx,
      )
      const { offsetPx, snappedMs } = calculateSnapAndOffset(rawDx, session)
      const targetMs =
        snappedMs ?? session.pressedStartMs + Math.round(offsetPx / snapshot.pixelsPerMs)
      clearSessionStyles(session)
      if (Math.abs(targetMs - session.pressedStartMs) < DRAG_MIN_DELTA_MS) {
        // 视为点击：预览文本弹回原位
        endTimePreview(true)
        handleSelectBlock(session.pressedLineId, session.modifiers)
        return
      }
      if (targetMs < 0) {
        endTimePreview(true)
        showToast('行首时间不能为负')
        return
      }
      // 提交路径：真值交给 React 重渲染，这里只清预览缓存
      endTimePreview(false)
      setLineStartWithPush(session.pressedLineId, targetMs)
      return
    }

    // 未越阈值 = 一次点击：按点选语义派发（无修饰键时即普通单选，保零.3）
    if (!session.dragging) {
      clearSessionStyles(session)
      // 先判「字卡 + 修饰键」：命中信息在按下瞬间记录，Ctrl toggle / Shift 范围选
      const chipHit = pressedChipRef.current
      pressedChipRef.current = null
      if (chipHit !== null) {
        applyChipModifierClick(chipHit.lineId, chipHit.indices, session.modifiers)
        return
      }
      handleSelectBlock(session.pressedLineId, session.modifiers)
      // 点行体（非字卡）且未按修饰键：已切分的行把游标钉回首字。
      // selectLine → commitLineSelection 只在「行内已有回放字级时间」时派生游标；
      // 「已切分但从未打时间」的行会得到 null，这里补一钉，保留改前点行即出蓝光的手感。
      // 指针捕获会把 event.target 重定向到平面容器，故用坐标反查真实命中元素。
      const hit = window.document.elementFromPoint(event.clientX, event.clientY)
      const onWordCard = hit !== null && hit.closest('[data-word-chip], [data-word-strip]') !== null
      const plainClick =
        !session.modifiers.ctrl && !session.modifiers.meta && !session.modifiers.shift && !event.altKey
      if (!onWordCard && plainClick) {
        const pressed = laidOutRef.current.find((item) => item.row.line.id === session.pressedLineId)
        if (pressed !== undefined && pressed.row.line.wordTimestamps.length > 0) {
          setWordCursor(session.pressedLineId, 0)
        }
      }
      // 点虚拟块 = 把播放头按到它的虚拟起点：只 seek，不写 document / 日志
      const pressedRow = laidOutRef.current.find(
        (item) => item.row.line.id === session.pressedLineId,
      )
      if (pressedRow?.row.isUntimed === true) {
        seekPlayhead(adapters, pressedRow.row.startMs)
      }
      return
    }

    // 越阈值但拖动被阻止：不动选区、不写日志（用户意图是拖动，被拦下不该顺手改选中）；
    // 顺带说明原因，别让用户以为"拖不动是坏了"
    if (session.mode === 'blocked') {
      clearSessionStyles(session)
      showToast('无法整组拖动：所选行含未打轴（或已删除）行，请先全部打轴')
      return
    }

    const rawPx = event.clientX - session.startClientX + dragPanPxRef.current
    // 与 move 完全同口径，避免松手落点与拖动预览不一致
    const { offsetPx } = calculateSnapAndOffset(rawPx, session)

    if (session.mode === 'single' && session.pressedIsUntimed) {
      // 单块未打轴：落点 = 原占位起点 + 位移，与原占位的差就是本次实际移动（保留既有语义，二.8）
      clearSessionStyles(session)
      const landedMs = Math.round(session.pressedStartMs + offsetPx / snapshot.pixelsPerMs)
      if (Math.abs(landedMs - session.pressedStartMs) < DRAG_MIN_DELTA_MS) {
        endTimePreview(true)
        return
      }
      endTimePreview(false)
      placeVirtualLineTime(session.pressedLineId, landedMs)
      // 单块提交后把选中推进到下一可见行
      selectNextVisibleLineAfterCommit(session.pressedLineId)
      return
    }

    // 提交兜底再夹一次，防吸附 / 取整越过 0 点
    const deltaMs = Math.max(
      Math.round(offsetPx / snapshot.pixelsPerMs),
      -session.minStartMs,
    )
    const clampedAtZero = deltaMs === 0 && session.minStartMs === 0
    if (Math.abs(deltaMs) < DRAG_MIN_DELTA_MS && !clampedAtZero) {
      clearSessionStyles(session)
      endTimePreview(true)
      return
    }
    if (clampedAtZero) {
      // 已在 0 点仍走正常提交口径：块停在 0 不弹回（零位移由数据层自然吞掉）
      clearSessionStyles(session)
      endTimePreview(false)
      moveLinesByOffset(session.moveLineIds, 0)
      return
    }

    // 多选拖动是"重大改变"：开关打开时先弹确认框，**不撤样式、不落日志**——
    // 块停在吸附落点等裁决。确认才撤样式 + 落一条 selection-offset，取消只撤样式（块弹回原位）。
    if (session.mode === 'multi' && useSettingsStore.getState().settings.confirmMajorChange) {
      moveNodes(session, offsetPx)
      updateTimePreview(deltaMs)
      pendingMajorRef.current = { session, deltaMs, lines: collectMajorChangeLines(session.moveLineIds) }
      setMajorDialogOpen(true)
      return
    }

    // 先撤临时位移，与下面的提交合批：新位置直接由回放结果给出
    clearSessionStyles(session)
    endTimePreview(false)
    // 单块 → 内部转 nudgeLine；多选 → 一条 selection-offset。共用同一口径
    moveLinesByOffset(session.moveLineIds, deltaMs)
    // 仅单块提交把选中推进到下一可见行；多选提交不动选区
    if (session.mode === 'single') selectNextVisibleLineAfterCommit(session.pressedLineId)
  }

  /** 取参与本次位移的行（行号 + 文本），供确认框展示。 */
  const collectMajorChangeLines = (ids: string[]): MajorChangeLine[] => {
    const wanted = new Set(ids)
    const result: MajorChangeLine[] = []
    lines.forEach((line, index) => {
      if (wanted.has(line.id)) result.push({ index: index + 1, text: line.text })
    })
    return result
  }

  /** 确认：撤临时位移（与提交合批）+ 落一条日志，与既有提交口径一致。 */
  const handleMajorConfirm = (): void => {
    const pending = pendingMajorRef.current
    pendingMajorRef.current = null
    setMajorDialogOpen(false)
    if (pending === null) return
    clearSessionStyles(pending.session)
    endTimePreview(false)
    moveLinesByOffset(pending.session.moveLineIds, pending.deltaMs)
  }

  /** 取消：只撤临时位移，块弹回原位；不写日志、不写选区。 */
  const handleMajorCancel = (): void => {
    const pending = pendingMajorRef.current
    pendingMajorRef.current = null
    setMajorDialogOpen(false)
    if (pending !== null) clearSessionStyles(pending.session)
    endTimePreview(true)
  }

  /** 指针被系统收回（触屏取消、窗口失焦等）：放弃本次拖动，不写日志。 */
  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>): void => {
    // 虚拟字卡没有拖动会话，取消时只需丢掉待发的点击
    if (virtualPressRef.current !== null && virtualPressRef.current.pointerId === event.pointerId) {
      virtualPressRef.current = null
      return
    }
    const session = dragRef.current
    if (session === null || session.pointerId !== event.pointerId) return
    dragRef.current = null
    stopEdgePanLoop()
    restoreFollowAfterDrag(session)
    clearSessionStyles(session)
    endTimePreview(true)
  }

  /**
   * Esc 取消拖拽：只在本次会话已越阈值（真正拖动）时生效。
   * 与 pointercancel 同口径 —— 撤临时位移、预览文本弹回原文、不写日志。
   */
  const escCancelRef = useRef<(event: KeyboardEvent) => void>(() => {})
  escCancelRef.current = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    const session = dragRef.current
    if (session === null || !session.dragging) return
    event.preventDefault()
    dragRef.current = null
    stopEdgePanLoop()
    restoreFollowAfterDrag(session)
    clearSessionStyles(session)
    endTimePreview(true)
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => escCancelRef.current(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handleFrame = useCallback((frame: TimelineFrame) => {
    const plane = planeRef.current
    if (plane !== null) {
      plane.style.transform = `translate3d(${-frame.view.startMs * frame.view.pixelsPerMs}px, 0, 0)`
    }
  }, [])

  useTimelineFrame(kernel, handleFrame)

  /**
   * 字卡条死区跟随滚动。
   *
   * 游标只在触碰容器左右 25% 边缘时才滚动字卡条，中间 50% 是死区（条不动）；
   * 容器本身没有溢出时绝不滚动。滚动只作用于这个 DOM 容器，
   * **不碰时间轴视口**（打轴时字卡飞出屏幕是合理预期，视口不跟随）。
   */
  useEffect(() => {
    if (wordCursor === null) return
    const plane = planeRef.current
    if (plane === null) return
    let strip: HTMLElement | null = null
    for (const block of Array.from(plane.querySelectorAll<HTMLElement>('[data-lyric-block]'))) {
      if (block.dataset.lineId === wordCursor.lineId) {
        strip = block.querySelector<HTMLElement>('[data-word-strip-scroll]')
        break
      }
    }
    if (strip === null) return
    const chip = strip.querySelector<HTMLElement>('[data-word-cursor]')
    if (chip === null) return
    // 没溢出就绝对不滚
    if (strip.scrollWidth <= strip.clientWidth) return
    const width = strip.clientWidth
    // 子项与容器同为 static，offsetParent 一致，相减得到「游标在条内容坐标里的左缘」
    const left = chip.offsetLeft - strip.offsetLeft
    const right = left + chip.offsetWidth
    if (left < strip.scrollLeft + width * 0.25) {
      strip.scrollTo({ left: left - width * 0.25, behavior: 'smooth' })
    } else if (right > strip.scrollLeft + width * 0.75) {
      strip.scrollTo({ left: right - width * 0.75, behavior: 'smooth' })
    }
  }, [wordCursor])

  return (
    <div
      data-lyric-track
      className="relative shrink-0 overflow-hidden border-t border-divider bg-canvas"
      style={{ height: `${LYRIC_TRACK_HEIGHT_PX}px` }}
      onClick={handleTrackClick}
      onPointerDown={handleTrackPointerDown}
    >
      {/* 两行静态底纹：不随横向平移移动，用来标识两条泳道 */}
      {Array.from({ length: LYRIC_ROW_COUNT }, (_, rowIndex) => (
        <div
          key={`stripe-${rowIndex}`}
          className={rowIndex % 2 === 1 ? 'absolute left-0 w-full bg-white/[0.015]' : 'absolute left-0 w-full'}
          style={{ top: `${rowIndex * LYRIC_ROW_HEIGHT_PX}px`, height: `${LYRIC_ROW_HEIGHT_PX}px` }}
        />
      ))}

      {/* 时间平面层：整层随视口横向平移，歌词块以轨道坐标写 left / top */}
      <div
        ref={planeRef}
        className="absolute left-0 top-0 h-full w-full will-change-transform"
        // 点选 / 拖动统一在此委托：块本身不接任何 pointer 回调
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <div
          ref={guideRef}
          data-snap-guide
          className="pointer-events-none absolute left-0 top-0 z-20 h-full w-px bg-accent"
          style={{ display: 'none' }}
        />
        {visibleRows.map((item) => (
          <LyricBlock
            key={item.row.line.id}
            line={item.row.line}
            times={item.row.times}
            wordTimes={item.row.wordTimes}
            startMs={item.row.startMs}
            spanMs={item.row.spanMs}
            isUntimed={item.row.isUntimed}
            isActive={item.row.line.id === activeLineId}
            inSelection={selectedLineIdSet.has(item.row.line.id)}
            pixelsPerMs={snapshot.pixelsPerMs}
            widthPx={item.widthPx}
            topPx={item.rowIndex * LYRIC_ROW_HEIGHT_PX}
            overlapsPrev={item.overlapsPrev}
            mode={item.mode}
            chips={item.row.chips}
            wordChips={item.wordChips}
            isDegraded={item.isDegraded}
            cursorWordIndex={
              wordCursor !== null && wordCursor.lineId === item.row.line.id
                ? wordCursor.wordIndex
                : null
            }
            selectedWordIndices={
              wordCursor !== null && wordCursor.lineId === item.row.line.id
                ? selectedWordIndices
                : EMPTY_WORD_INDICES
            }
            // 真实时间为 null 的字 = 用了虚拟坐标；块内只负责透传，不在这里算时间
            virtualWordIndices={item.row.wordTimes.flatMap((time, index) =>
              time === null ? [index] : [],
            )}
          />
        ))}
      </div>

      {rows.length === 0 ? (
        <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[11px] text-neutral-600">
          没有歌词行
        </span>
      ) : null}

      {/* 重大改变确认框：挂到 body，z-40 盖在保留临时位移的块（zIndex=10）之上 */}
      <MajorChangeDialog
        open={majorDialogOpen}
        lines={pendingMajorRef.current?.lines ?? []}
        deltaMs={pendingMajorRef.current?.deltaMs ?? 0}
        onConfirm={handleMajorConfirm}
        onCancel={handleMajorCancel}
      />
    </div>
  )
}
