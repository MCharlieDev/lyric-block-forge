import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { getReplayedLineTimes, getReplayedWordTime, type LyricLine } from '@core'
import { selectVisibleLines, useEditorStore } from '../stores/editorStore'
import { shiftSelectionLines } from '../utils/editorCommands'
import { formatTimecode } from '../utils/format'
import { LineActionIcon } from './LineActionIcons'
import { LineActionSheet, type LineActionItem } from './LineActionSheet'
import { PanelFrame } from './PanelFrame'

/** 表头整体偏移框：去掉首尾空白与全部千分位逗号后要求整数；非法返回 null。 */
function parseShiftDraft(text: string): number | null {
  const normalized = text.trim().replace(/,/g, '')
  if (!/^-?\d+$/.test(normalized)) return null
  return Number(normalized)
}

/** 表头整体偏移框：提交 / 失焦时补千分位（-1250 → -1,250），编辑中不格式化。 */
function formatShiftDraft(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/**
 * 收窄断点 —— 量的是**歌词列表面板自身**的宽度，不是视口宽度。
 *
 * 行内固定开销（px 计）：左内边距 12 + 序号 24 + 时间列 80 + 热区内 3 个 gap 共 36
 * + 标签列 33~95 + 按钮组 148（5 × 28 + 4 × 2）+ 右侧留白 ~16，
 * 合计约 350~410；低于 440 时文本列会被挤到没法读，因此收窄。
 * 这是临时值，等真机测试后再调，不写死在行内。
 */
export const PANEL_NARROW_WIDTH_PX = 440

/**
 * 从节点向上找到最近的纵向滚动容器。
 *
 * 滚动容器是 PanelFrame 内部的 `overflow-auto` 节点，且没有 `position: relative`，
 * 因此不能用 `offsetTop`（它相对的是不确定的 offsetParent）。这里按计算样式识别，
 * 不依赖具体的 Tailwind 类名。
 */
function findScrollParent(element: HTMLElement): HTMLElement | null {
  let node = element.parentElement
  while (node !== null) {
    const overflowY = getComputedStyle(node).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') return node
    node = node.parentElement
  }
  return null
}

/**
 * 歌词块面板。
 *
 * 交互设计（架构文档 §6.3）：拖动歌词块比输入时间戳直观得多。
 * - 拖动行级 → 字级时间戳整体平移，保持相对间距；
 * - 拖动字级 → 只改该字起始时间，非法位置直接阻止；
 * - 拖动过程中不写日志，**松手时才生成一条**操作记录。
 *
 * 行内操作（本轮）：每行右侧五个按钮 —— 上移 / 下移 / 新建 / 删除 / ⋮。
 * 前四个在空间足够时外显；面板收窄到 {@link PANEL_NARROW_WIDTH_PX} 以下时只留 ⋮，
 * 前四个收进 ⋮ 打开的弹窗底部（弹窗底部**永远**有这四个，与外显与否无关）。
 * 「行编辑」⌄ 弹窗的内容是下一轮（B-UI-2）的事。
 */
export function LyricBlockPanel() {
  const document = useEditorStore((state) => state.document)
  const replay = useEditorStore((state) => state.replay)
  // 订阅的是 document / replay 两个稳定引用，派生放在 useMemo 里：
  // 直接订阅派生结果会每次返回新数组，导致无限重渲染
  const lines = useMemo(() => selectVisibleLines(document, replay), [document, replay])
  const activeLineId = useEditorStore((state) => state.selection.activeLineId)
  const anchorLineId = useEditorStore((state) => state.selection.anchorLineId)
  // 订阅 lineIds 原始引用（store 变更时才换新数组），Set 派生放 useMemo：
  // 在 selector 里新建 Set 会每次返回新引用，导致无限重渲染
  const selectedLineIds = useEditorStore((state) => state.selection.lineIds)
  const selectedLineIdSet = useMemo(() => new Set(selectedLineIds), [selectedLineIds])
  const selectLine = useEditorStore((state) => state.selectLine)
  const setWordCursor = useEditorStore((state) => state.setWordCursor)
  const setCursorOnly = useEditorStore((state) => state.setCursorOnly)
  const toggleLineSelection = useEditorStore((state) => state.toggleLineSelection)
  const selectLineRange = useEditorStore((state) => state.selectLineRange)
  const setLineSelection = useEditorStore((state) => state.setLineSelection)
  const swapLineText = useEditorStore((state) => state.swapLineText)
  const removeLine = useEditorStore((state) => state.removeLine)
  const appendBlankLine = useEditorStore((state) => state.appendBlankLine)

  // 当前渲染的全部可见行 ID（表头全选的集合来源）
  const visibleIds = useMemo(() => lines.map((line) => line.id), [lines])
  const selectedVisibleCount = useMemo(
    () => lines.reduce((count, line) => (selectedLineIdSet.has(line.id) ? count + 1 : count), 0),
    [lines, selectedLineIdSet],
  )
  const allSelected = visibleIds.length > 0 && selectedVisibleCount === visibleIds.length
  const someSelected = selectedVisibleCount > 0 && !allSelected
  // 原生 indeterminate 只能通过属性写入，无法由 JSX 表达
  const selectAllRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (selectAllRef.current !== null) selectAllRef.current.indeterminate = someSelected
  }, [someSelected])

  /** 行内多选框：纯勾选，不移动 active/anchor（active 为空时由 store 落到首个勾行）。 */
  const toggleRowSelection = (lineId: string, checked: boolean) => {
    const next = checked
      ? [...selectedLineIds.filter((id) => id !== lineId), lineId]
      : selectedLineIds.filter((id) => id !== lineId)
    setLineSelection(next, activeLineId, anchorLineId)
  }

  /** 表头全选：勾上当前渲染的全部行；取消时三字段一并清空。 */
  const toggleSelectAll = (checked: boolean) => {
    if (checked) setLineSelection(visibleIds, activeLineId, anchorLineId)
    else setLineSelection([], null, null)
  }

  // 行节点表：键 = 行 ID，值 = 该行的**可聚焦元素**（role=button 文本热区）。
  // activeLineId 变化时据此定位目标行：既用于滚动居中，也用于把 DOM 焦点移过去。
  const itemRefs = useRef(new Map<string, HTMLDivElement>())
  // 观测列表自身宽度（见 PANEL_NARROW_WIDTH_PX 注释：面板宽度 ≠ 视口宽度）
  const listRef = useRef<HTMLUListElement | null>(null)
  const [narrow, setNarrow] = useState(false)

  // ⋮ 弹窗：只记"哪一行"，行本身由 sheetLineId 推导出目标行与行号
  const [sheetLineId, setSheetLineId] = useState<string | null>(null)
  // 触发当前弹窗的 ⋮ 按钮：关闭后把焦点还回去（同层有多个 ⋮，只能靠事件源定位）
  const sheetTriggerRef = useRef<HTMLButtonElement | null>(null)
  // 关闭的唯一出口：四条关闭路径（Esc / × / 遮罩 / 操作与取消保存）都经过它。
  // 行被删后按钮已卸载 → isConnected 为假，自动跳过（不是额外分支，是不变量）。
  const closeSheet = useCallback(() => {
    setSheetLineId(null)
    const trigger = sheetTriggerRef.current
    if (trigger !== null && trigger.isConnected) trigger.focus()
  }, [])

  // 断点判定：用 ResizeObserver 测面板自身宽度。
  // 不用 CSS 媒体查询 —— 媒体查询量的是视口，而右侧日志面板可收起 / 展开
  // （w-80 ↔ w-9），视口宽度不变时歌词面板宽度会变。
  useLayoutEffect(() => {
    const list = listRef.current
    if (list === null) return
    const observer = new ResizeObserver((entries) => {
      setNarrow((entries[0]?.contentRect.width ?? 0) < PANEL_NARROW_WIDTH_PX)
    })
    observer.observe(list)
    return () => observer.disconnect()
  }, [])

  // 选中的歌词块在时间轴被点击后，把列表滚到对应行并垂直居中。
  // 只依赖 activeLineId：不监听 scroll 事件，因此不会打断用户的手动滚动。
  // 新建行后也是靠这条路径把新行滚到可见。
  useEffect(() => {
    if (activeLineId === null) return
    const row = itemRefs.current.get(activeLineId)
    if (row === undefined) return
    const container = findScrollParent(row)
    if (container === null) return

    const containerRect = container.getBoundingClientRect()
    const rowRect = row.getBoundingClientRect()
    const rowHeight = rowRect.height
    // 相对量代替 offsetTop：offsetParent 不可靠。
    // 夹到 [0, maxTop] 后，靠近两端时自然贴边，不会滚出空白。
    const desired = container.scrollTop + (rowRect.top - containerRect.top) - (container.clientHeight - rowHeight) / 2
    const maxTop = container.scrollHeight - container.clientHeight
    const target = Math.min(Math.max(desired, 0), maxTop)

    // 已在居中位置附近（偏差不足一行高）→ 不动，避免点击面板自身行时抖动
    if (Math.abs(target - container.scrollTop) < rowHeight) return

    container.scrollTo({ top: target, behavior: 'smooth' })
  }, [activeLineId])

  // 焦点跟随光标：`activeLineId` 是「当前行」的唯一真源，DOM 焦点永远跟随它。
  // 时间轴块（tabIndex=-1）永远无法承载焦点，所以只能是焦点跟随选区，不能反过来。
  // 防自激：目标行已是 activeElement 时直接返回 —— 否则 focus → onFocus →
  // setCursorOnly → activeLineId 变化 → 本 effect → focus 会形成回环。
  // 不在 itemRefs（非可见 / 已删行）时不操作，焦点回落 body 可接受。
  useEffect(() => {
    if (activeLineId === null) return
    const row = itemRefs.current.get(activeLineId)
    if (row === undefined || !row.isConnected) return
    if (window.document.activeElement === row) return
    // preventScroll：滚动居中由上面那条 effect 负责，这里不抢滚动
    row.focus({ preventScroll: true })
  }, [activeLineId])

  /** 组装一行的四个操作。上移 / 下移的禁用态按**可见行下标**判断。 */
  const buildActions = (line: LyricLine, index: number): LineActionItem[] => [
    {
      key: 'move-up',
      label: '上移',
      // 用可见行下标：删除会让可见行变少，用 document 下标判断会错位
      disabled: index === 0,
      onSelect: () => {
        const previous = lines[index - 1]
        if (previous !== undefined) swapLineText(line.id, previous.id)
      },
    },
    {
      key: 'move-down',
      label: '下移',
      disabled: index === lines.length - 1,
      onSelect: () => {
        const next = lines[index + 1]
        if (next !== undefined) swapLineText(line.id, next.id)
      },
    },
    {
      key: 'insert',
      label: '新建',
      onSelect: () => {
        // 插到被点击的这一行下方，并把新行选中（滚动到可见由上方的 effect 负责）
        const newLineId = appendBlankLine('', line.id)
        selectLine(newLineId)
      },
    },
    {
      key: 'delete',
      label: '删除',
      // 不做二次确认：删除可撤销（选中态漂移由 store 的 removeLine 处理）
      onSelect: () => removeLine(line.id),
    },
  ]

  const sheetLine = sheetLineId === null ? null : lines.find((line) => line.id === sheetLineId) ?? null
  const sheetIndex = sheetLine === null ? -1 : lines.findIndex((line) => line.id === sheetLine.id)

  // 弹窗指向的行被删掉 / 被撤销掉时立刻关闭，避免弹窗挂在一个不存在的行上
  useEffect(() => {
    if (sheetLineId !== null && sheetLine === null) closeSheet()
  }, [sheetLineId, sheetLine, closeSheet])

  // 表头「整体偏移」：草稿 + 上一次有效值（仅 Esc 用它回填）。
  // 编辑中允许裸数字（不插千分位，避免光标跳），只在提交成功或合法失焦时格式化。
  const [shiftDraft, setShiftDraft] = useState('')
  const [shiftLastValid, setShiftLastValid] = useState('')
  const shiftDelta = parseShiftDraft(shiftDraft)
  // Esc 回填后紧跟着 blur：让这次 blur 跳过格式化，避免用旧草稿覆盖回填值
  const skipBlurFormatRef = useRef(false)

  const applyShift = useCallback(() => {
    const delta = parseShiftDraft(shiftDraft)
    if (delta === null) return
    shiftSelectionLines(delta)
    // 保留数值（不累加、不清空），只把展示形态改成带千分位
    const formatted = formatShiftDraft(delta)
    setShiftDraft(formatted)
    setShiftLastValid(formatted)
  }, [shiftDraft])

  // 失焦口径：合法且非空 → 只补千分位；空 / 非法 → 原样保留（按钮保持 disabled）。
  // 不回填 lastValid —— 那是 Esc 独有的行为。
  const handleShiftBlur = useCallback(() => {
    if (skipBlurFormatRef.current) {
      skipBlurFormatRef.current = false
      return
    }
    const delta = parseShiftDraft(shiftDraft)
    if (delta === null) return
    const formatted = formatShiftDraft(delta)
    setShiftDraft(formatted)
    setShiftLastValid(formatted)
  }, [shiftDraft])

  const handleShiftKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        applyShift()
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        skipBlurFormatRef.current = true
        setShiftDraft(shiftLastValid)
        event.currentTarget.blur()
      }
    },
    [applyShift, shiftLastValid],
  )

  return (
    <>
      <PanelFrame
        title="歌词块"
        className="flex-1"
        headerLead={
          <span className="flex min-w-0 shrink items-center gap-1">
            <input
              ref={selectAllRef}
              type="checkbox"
              data-line-select-all=""
              aria-label="全选歌词行"
              checked={allSelected}
              onChange={(event) => toggleSelectAll(event.currentTarget.checked)}
              className="h-4 w-4"
            />
            <span className="text-[11px] text-neutral-500">全选</span>
            <span className="flex min-w-0 shrink items-center gap-1">
              <input
                data-line-shift-input=""
                inputMode="numeric"
                placeholder="±毫秒"
                aria-label="整体偏移毫秒"
                value={shiftDraft}
                onChange={(event) => setShiftDraft(event.currentTarget.value)}
                onKeyDown={handleShiftKeyDown}
                onBlur={handleShiftBlur}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
                className="h-6 w-[72px] min-w-0 shrink rounded border border-white/10 bg-white/5 px-1.5 text-right text-[11px] tabular-nums"
              />
              <button
                type="button"
                data-line-shift-apply=""
                disabled={shiftDelta === null}
                onClick={applyShift}
                className="h-6 shrink-0 whitespace-nowrap rounded border border-white/10 bg-white/5 px-2 text-[11px] text-neutral-300 hover:bg-white/10 disabled:opacity-40"
              >
                移动
              </button>
            </span>
          </span>
        }
        actions={
          <span className="shrink-0 whitespace-nowrap text-[11px] text-neutral-500">共 {lines.length} 行</span>
        }
      >
        <ul ref={listRef} className="divide-y divide-divider/60">
          {lines.map((line, index) => {
            const times = getReplayedLineTimes(replay, line.id)
            const isActive = line.id === activeLineId
            const inSelection = selectedLineIdSet.has(line.id)
            const actions = buildActions(line, index)
            const tags: string[] = []
            if (times.length > 1) tags.push(`行级×${times.length}`)
            else if (times.length === 1) tags.push('行级')
            if (line.wordTimestamps.length > 0) tags.push('字级')
            if (line.translation !== undefined) tags.push('双语')
            return (
              <li
                key={line.id}
                data-line-row={line.id}
                className={`transition-colors ${
                  isActive ? 'bg-accent/10' : inSelection ? 'bg-accent/5' : 'hover:bg-white/5'
                }`}
              >
                {/*
                  行根必须是 div 而不是 button：右侧要嵌独立 button，
                  而 button 不能嵌套 button（HTML 规范，浏览器行为未定义）。
                  文本热区保留 role=button + tabIndex + Enter，补回键盘可达性。
                  Space 不在行内处理：交给全局打轴（stampAtCursor），
                  否则行处理器会先把选区拉回焦点行。
                */}
                <div className="flex items-start">
                  {/*
                    行首多选框 + 序号：收紧为独立子容器，摆脱行级 gap-3。
                    只增删选区，不移动 active/anchor（避免勾 5 行让空格打轴目标跳走）。
                    mt-1.5 让 16px 的框在行高内与首行文本视觉居中。
                  */}
                  <div className="flex shrink-0 items-start gap-0 self-start">
                    <label className="mt-1.5 flex h-6 w-6 shrink-0 items-center justify-center">
                      <input
                        type="checkbox"
                        data-line-select={line.id}
                        aria-label={`选择第 ${index + 1} 行`}
                        checked={inSelection}
                        onChange={(event) => toggleRowSelection(line.id, event.currentTarget.checked)}
                        onClick={(event) => event.stopPropagation()}
                        className="h-4 w-4"
                      />
                    </label>
                    <span className="w-[18px] shrink-0 pt-2.5 text-right text-[11px] text-neutral-600">
                      {index + 1}
                    </span>
                  </div>
                  <div
                    role="button"
                    tabIndex={0}
                    ref={(element) => {
                      if (element === null) itemRefs.current.delete(line.id)
                      else itemRefs.current.set(line.id, element)
                    }}
                    onFocus={(event) => {
                      // 守卫 1（防自激）：光标已在此行（含「焦点跟随」effect 的程序化聚焦）→ 早退
                      if (useEditorStore.getState().selection.activeLineId === line.id) return
                      // 守卫 2（防误清）：只有键盘聚焦（Tab）才走「清空选中」；
                      // 鼠标点击的行聚焦交给 onClick，否则点击 / Ctrl+click 会先被清空
                      if (!event.currentTarget.matches(':focus-visible')) return
                      setCursorOnly(line.id)
                    }}
                    onClick={(event) => {
                      // 修饰键分派：Shift 范围选 > Ctrl/Cmd 切换 > 普通单选
                      if (event.shiftKey) selectLineRange(line.id)
                      else if (event.ctrlKey || event.metaKey) toggleLineSelection(line.id)
                      else {
                        selectLine(line.id)
                        // 选行即落字级：有字时间戳的行光标落到首字；
                        // 无字级的行清空游标，避免上一行的幽灵字游标残留
                        if (line.wordTimestamps.length > 0) setWordCursor(line.id, 0)
                        else setWordCursor(null)
                      }
                    }}
                    onKeyDown={(event) => {
                      // Enter = 正式选中该行（等同点击）；Space 交给全局打轴
                      if (event.key !== 'Enter') return
                      // 带修饰键的 Enter 交给 window hotkeys（Ctrl/Cmd+Enter = 开关选区）
                      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
                      event.preventDefault()
                      selectLine(line.id)
                      // 与点击同口径：Enter 选中后同样落字级 / 清幽灵游标
                      if (line.wordTimestamps.length > 0) setWordCursor(line.id, 0)
                      else setWordCursor(null)
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 px-3 py-2 focus:outline-none"
                  >
                    <span className="w-20 shrink-0 pt-0.5 font-mono text-[11px] text-neutral-400">
                      {times.length === 0 ? (
                        <span className="block">--:--.---</span>
                      ) : (
                        times.map((timeMs, timeIndex) => (
                          <span
                            key={`${line.id}-t${timeIndex}`}
                            className="block"
                            // 拖拽实时预览：一行可能有多个时间戳，每个 span 带自己的基准值
                            data-preview-time=""
                            data-base-ms={timeMs}
                          >
                            {formatTimecode(timeMs)}
                          </span>
                        ))
                      )}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-neutral-100">{line.text}</span>

                      {line.translation !== undefined ? (
                        <span className="mt-0.5 block truncate text-xs text-neutral-400">
                          {line.translation}
                        </span>
                      ) : null}

                      {line.romanization !== undefined ? (
                        <span className="mt-0.5 block truncate text-xs text-neutral-500">
                          {line.romanization}
                        </span>
                      ) : null}

                      {line.wordTimestamps.length > 0 ? (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {line.wordTimestamps.map((word, wordIndex) => {
                            const wordMs = getReplayedWordTime(replay, line.id, wordIndex)
                            return (
                              <span
                                key={`${line.id}-${wordIndex}`}
                                className="rounded border border-divider px-1.5 py-0.5 text-[11px] text-neutral-400"
                              >
                                {word.text}
                                <span className="ml-1 font-mono text-neutral-600">
                                  {wordMs === null ? '--' : wordMs}
                                </span>
                              </span>
                            )
                          })}
                        </span>
                      ) : null}
                    </span>

                    {/* 收窄态隐藏标签列：条件不渲染（而非 visibility / opacity），不占布局宽度 */}
                    {narrow ? null : (
                      <span className="shrink-0 pt-0.5 text-[11px] text-neutral-600">
                        {tags.length > 0 ? tags.join(' + ') : '未打轴'}
                      </span>
                    )}
                  </div>

                  {/* 前四个按钮：空间足够才外显；收窄时它们只存在于 ⋮ 弹窗底部 */}
                  {narrow ? null : (
                    <div className="flex shrink-0 items-center gap-0.5 py-2 pr-2">
                      {actions.map((action) => (
                        <button
                          key={action.key}
                          type="button"
                          disabled={action.disabled === true}
                          aria-label={action.label}
                          title={action.label}
                          onClick={action.onSelect}
                          className="flex h-7 w-7 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-white/10 hover:text-neutral-100 disabled:cursor-not-allowed disabled:text-neutral-700 disabled:hover:bg-transparent"
                        >
                          <LineActionIcon name={action.key} />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* ⋮ 永远外显 */}
                  <div className="shrink-0 py-2 pr-2">
                    <button
                      type="button"
                      aria-label="行操作"
                      title="行操作"
                      aria-haspopup="menu"
                      aria-expanded={sheetLineId === line.id}
                      onClick={(event) => {
                        sheetTriggerRef.current = event.currentTarget
                        setSheetLineId(line.id)
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-white/10 hover:text-neutral-100"
                    >
                      <LineActionIcon name="more" />
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>

        {/* 空状态：与时间轴空状态同字号、同色阶；文案是引导式而非陈述式 */}
        {lines.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-6 py-10 text-center">
            <span className="text-[11px] text-neutral-600">还没有歌词</span>
            <span className="text-[11px] text-neutral-600">
              试试导入 LRC、从剪贴板粘贴，或手动输入
            </span>
          </div>
        ) : null}
      </PanelFrame>

      <LineActionSheet
        line={sheetLine}
        lineIndex={sheetIndex}
        items={sheetLine === null ? [] : buildActions(sheetLine, sheetIndex)}
        onClose={closeSheet}
      />
    </>
  )
}
