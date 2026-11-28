import { useEffect, useMemo, useRef, useState } from 'react'
import { getLifecycleHistory, type OperationDelta, type OperationLogEntry } from '@core'
import {
  LOG_TAB_EMPTY_HINT,
  LOG_TABS,
  OPERATION_KIND_LABEL,
  OPERATION_STATUS_LABEL,
} from '../labels'
import { selectVisibleEntries, useEditorStore } from '../stores/editorStore'
import { showToast } from '../stores/toastStore'
import { formatLogTime, formatOffset, formatTimecode } from '../utils/format'
import { LogFilterPopover } from './LogFilterPopover'
import { PanelFrame } from './PanelFrame'

/**
 * 日志面板：一份**工作日志**。
 *
 * 五个页签：总 / 修改 / 报错 / 已归档 / 忽略。
 *
 * 模型要点：日志里**只有修改记录**。撤销与恢复不产生新条目，
 * 只是把原记录的状态在"生效中 / 已撤销"之间翻转，并追加一条生命周期事件。
 * 因此：
 * - "修改"页签只看生效中的修改；
 * - "已归档"页签装被撤销的原始修改记录本身，展开可看完整详情并恢复；
 * - "总"页签里已撤销的记录按开关显示为细行 / 隐藏 / 正常，
 *   点细行不跳时间轴，而是跳到"已归档"并展开那条记录。
 *
 * "报错 / 忽略"页签等待校验层接入。
 */

/** 日志面板属性。 */
interface LogPanelProps {
  /**
   * 渲染形态：
   * - `desktop`（默认）：包 `PanelFrame` 卡片外壳，供右侧栏使用；
   * - `sheet`：去掉卡片外壳，根节点自行撑满（`flex min-h-0 flex-1 flex-col`），
   *   供移动端底部抽屉使用——列表因此拿到定高，成为唯一滚动容器。
   */
  variant?: 'desktop' | 'sheet'
}

export function LogPanel({ variant = 'desktop' }: LogPanelProps) {
  const log = useEditorStore((state) => state.log)
  const logView = useEditorStore((state) => state.logView)
  const selectedEntryIds = useEditorStore((state) => state.selection.entryIds)
  const setLogTab = useEditorStore((state) => state.setLogTab)
  const toggleEntrySelection = useEditorStore((state) => state.toggleEntrySelection)
  const selectEntries = useEditorStore((state) => state.selectEntries)
  const clearEntrySelection = useEditorStore((state) => state.clearEntrySelection)
  const toggleEntryExpanded = useEditorStore((state) => state.toggleEntryExpanded)
  const openArchivedEntry = useEditorStore((state) => state.openArchivedEntry)
  const undoLastAction = useEditorStore((state) => state.undoLastAction)
  const undoSelectedEntries = useEditorStore((state) => state.undoSelectedEntries)
  const restoreSelectedEntries = useEditorStore((state) => state.restoreSelectedEntries)
  // 注意：不能写成 useEditorStore(selectVisibleEntries)。
  // selector 每次都会返回新数组引用，会触发 useSyncExternalStore 的快照缓存警告。
  const entries = useMemo(() => selectVisibleEntries(log, logView), [log, logView])

  const listRef = useRef<HTMLDivElement>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const isArchivedTab = logView.tab === 'archived'
  const isSheet = variant === 'sheet'

  // 圆点只反映「当前页签真正生效」的筛选：状态与已撤销显示仅「总」页签有意义
  const isFilterActive =
    Boolean(logView.filter.kinds) ||
    (logView.tab === 'all' &&
      (Boolean(logView.filter.statuses) || logView.archivedDisplay !== 'thin'))

  // 「细行」判定与传给行组件的 `thin` 同源，全选口径直接复用，避免两处逻辑漂移
  const showsThinRows = logView.tab === 'all' && logView.archivedDisplay === 'thin'
  const isThinEntry = (entry: OperationLogEntry): boolean =>
    showsThinRows && entry.status === 'undone'
  // 全选只覆盖「当前筛选下可见且有勾选框」的条目：细行没有 checkbox，必须排除
  const selectableIds = entries.filter((entry) => !isThinEntry(entry)).map((entry) => entry.id)
  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selectedEntryIds.includes(id))
  const someSelected =
    !allSelected && selectableIds.some((id) => selectedEntryIds.includes(id))
  const selectAllRef = useRef<HTMLInputElement>(null)

  // indeterminate 是 DOM 属性、不是受控属性，只能命令式同步
  useEffect(() => {
    if (selectAllRef.current !== null) selectAllRef.current.indeterminate = someSelected
  }, [someSelected])

  const handleUndoLast = (): void => {
    if (!undoLastAction()) showToast('没有可撤销的记录')
  }

  // 从"总"页签细行跳过来时滚动定位一次，避免记录在长列表里看不见。
  // 焦点高亮会一直保留到切页签，这样用户能看清到底跳到了哪一条。
  useEffect(() => {
    if (!logView.focusEntryId) return
    const node = listRef.current?.querySelector(`[data-entry-id="${logView.focusEntryId}"]`)
    if (node instanceof HTMLElement) node.scrollIntoView({ block: 'nearest' })
  }, [logView.focusEntryId])

  const body = (
    <>
      {/* 页签 */}
        <nav className="flex shrink-0 gap-px border-b border-divider px-2 pt-2">
          {LOG_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setLogTab(tab.id)}
              className={`rounded-t px-2.5 py-1 text-[11px] max-md:py-2 max-md:text-xs ${
                logView.tab === tab.id
                  ? 'bg-canvas text-neutral-100'
                  : 'text-neutral-500 hover:text-neutral-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {/* 头部：全选 + 撤销 / 计数 + 筛选，全部收在一行 */}
        <div
          data-log-header
          className="flex shrink-0 items-center gap-2 border-b border-divider px-3 py-1.5"
        >
          <label className="flex items-center gap-1.5 text-[11px] text-neutral-400 max-md:min-h-8 max-md:gap-2 max-md:text-xs">
            <input
              ref={selectAllRef}
              type="checkbox"
              data-select-all
              checked={allSelected}
              aria-checked={someSelected ? 'mixed' : undefined}
              onChange={(event) => {
                if (event.target.checked) selectEntries(selectableIds)
                else clearEntrySelection()
              }}
              className="h-3 w-3 max-md:h-4 max-md:w-4 accent-accent"
            />
            全选
          </label>
          <div className="ml-auto flex items-center gap-2">
            {selectedEntryIds.length === 0 ? (
              <button
                type="button"
                data-undo-last
                title="撤销最后一步 (Ctrl+Z)"
                onClick={handleUndoLast}
                className="rounded border border-divider px-2 py-0.5 text-[11px] text-neutral-300 hover:border-accent/60 hover:text-accent max-md:min-h-[30px] max-md:px-3 max-md:py-1 max-md:text-xs"
              >
                撤销
              </button>
            ) : (
              <>
                <span data-selection-count className="text-[11px] text-neutral-600">
                  已选 {selectedEntryIds.length} 条
                </span>
                {isArchivedTab ? (
                  <button
                    type="button"
                    data-restore-selected
                    onClick={restoreSelectedEntries}
                    className="rounded border border-divider px-2 py-0.5 text-[11px] text-neutral-300 hover:border-accent/60 hover:text-accent max-md:min-h-[30px] max-md:px-3 max-md:py-1 max-md:text-xs"
                  >
                    恢复所选
                  </button>
                ) : (
                  <button
                    type="button"
                    data-undo-selected
                    onClick={undoSelectedEntries}
                    className="rounded border border-divider px-2 py-0.5 text-[11px] text-neutral-300 hover:border-accent/60 hover:text-accent max-md:min-h-[30px] max-md:px-3 max-md:py-1 max-md:text-xs"
                  >
                    撤销所选
                  </button>
                )}
                <button
                  type="button"
                  data-clear-selection
                  onClick={clearEntrySelection}
                  className="text-[11px] text-neutral-600 hover:text-neutral-400 max-md:px-2 max-md:py-1.5 max-md:text-xs"
                >
                  清空
                </button>
              </>
            )}
            {/* 筛选：与全选 / 撤销共用一行；弹层为卡内下拉，不受卡片边界裁切 */}
            <div className="relative ml-1 shrink-0">
              <button
                type="button"
                data-log-filter-toggle
                title="筛选"
                onClick={() => setFilterOpen((open) => !open)}
                className={`relative rounded border px-2 py-0.5 text-[11px] max-md:px-3 max-md:py-1.5 max-md:text-sm ${
                  isFilterActive
                    ? 'border-accent/60 text-accent'
                    : 'border-divider text-neutral-400 hover:text-neutral-300'
                }`}
              >
                筛选 ▾
                {isFilterActive ? (
                  <span
                    data-filter-dot
                    className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-accent"
                  />
                ) : null}
              </button>
              {filterOpen ? (
                <>
                  {isSheet ? null : (
                    <button
                      type="button"
                      aria-label="关闭筛选"
                      onClick={() => setFilterOpen(false)}
                      className="fixed inset-0 z-10 cursor-default bg-black/40 md:bg-transparent"
                    />
                  )}
                  <LogFilterPopover onClose={() => setFilterOpen(false)} />
                </>
              ) : null}
            </div>
          </div>
        </div>

        {/* 列表 */}
        <div
          ref={listRef}
          data-log-list
          className="min-h-0 flex-1 overflow-auto max-md:pb-[calc(env(safe-area-inset-bottom)+8px)]"
        >
          {entries.length === 0 ? (
            <p className="px-3 py-6 text-center text-[11px] text-neutral-600">
              {LOG_TAB_EMPTY_HINT[logView.tab]}
            </p>
          ) : (
            <ul className="divide-y divide-divider/50">
              {entries.map((entry) => (
                <LogEntryRow
                  key={entry.id}
                  entry={entry}
                  archivedTab={isArchivedTab}
                  thin={isThinEntry(entry)}
                  selected={selectedEntryIds.includes(entry.id)}
                  highlighted={logView.focusEntryId === entry.id}
                  expanded={logView.expandedEntryIds.includes(entry.id)}
                  onToggleSelect={() => toggleEntrySelection(entry.id)}
                  onToggleExpand={() => toggleEntryExpanded(entry.id)}
                  onOpenArchived={() => openArchivedEntry(entry.id)}
                />
              ))}
            </ul>
          )}
        </div>
    </>
  )

  if (isSheet) {
    return (
      <div data-log-variant="sheet" className="relative flex min-h-0 flex-1 flex-col">
        {body}
        {/* 抽屉内遮罩：挂在本节点（relative）上，只盖面板内容区；
            不能用 fixed——会被 BottomSheet 根节点的 transform 捕获 */}
        {filterOpen ? (
          <button
            type="button"
            aria-label="关闭筛选"
            onClick={() => setFilterOpen(false)}
            className="absolute inset-0 z-10 cursor-default bg-black/40"
          />
        ) : null}
      </div>
    )
  }

  return (
    <PanelFrame title="工作日志" hint="随文档保存" className="flex-1">
      <div data-log-variant="desktop" className="flex h-full flex-col">
        {body}
      </div>
    </PanelFrame>
  )
}

/** 单条日志记录属性。 */
interface LogEntryRowProps {
  /** 日志记录 */
  entry: OperationLogEntry
  /** 是否处于"已归档"页签（那里的记录一定都是已撤销的） */
  archivedTab: boolean
  /** 是否渲染成"总"页签里的细行 */
  thin: boolean
  /** 是否被勾选 */
  selected: boolean
  /** 是否为刚跳转过来的焦点记录 */
  highlighted: boolean
  /** 是否展开详情 */
  expanded: boolean
  /** 切换勾选 */
  onToggleSelect: () => void
  /** 切换展开 */
  onToggleExpand: () => void
  /** 跳到"已归档"页签并展开 */
  onOpenArchived: () => void
}

/**
 * 单条日志记录。
 *
 * 三种形态：
 * - 细行（"总"页签里的已撤销记录）：只有时间、动作类型与"已撤销"，点击跳到"已归档"；
 * - 折叠行：标题行 + 描述 + 时间，点击展开；
 * - 展开行：额外显示影响范围、原变化量与状态历史。
 */
function LogEntryRow({
  entry,
  archivedTab,
  thin,
  selected,
  highlighted,
  expanded,
  onToggleSelect,
  onToggleExpand,
  onOpenArchived,
}: LogEntryRowProps) {
  const undone = entry.status === 'undone'

  if (thin) {
    return (
      <li data-entry-id={entry.id}>
        <button
          type="button"
          onClick={onOpenArchived}
          className="flex w-full items-center gap-2 py-0.5 pl-3 pr-2 text-left text-[10px] text-neutral-600 hover:text-neutral-400 max-md:min-h-7 max-md:py-1.5 max-md:text-[11px]"
        >
          <span className="font-mono">{formatLogTime(entry.createdAt)}</span>
          <span>{OPERATION_KIND_LABEL[entry.kind]}</span>
          <span className="text-neutral-700">已撤销 · 点击到已归档查看</span>
        </button>
      </li>
    )
  }

  const offset = entry.delta.mode === 'offset' ? formatOffset(entry.delta.offsetMs) : null
  const history = getLifecycleHistory(entry)

  return (
    <li
      data-entry-id={entry.id}
      className={`px-2 py-1.5 ${undone && !archivedTab ? 'opacity-45' : ''} ${
        highlighted ? 'bg-accent/10' : ''
      }`}
    >
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggleSelect}
          className="h-3 w-3 max-md:h-4 max-md:w-4 mt-1 shrink-0 accent-accent"
        />
        <button type="button" onClick={onToggleExpand} className="min-w-0 flex-1 text-left">
          <div className="flex items-center gap-1.5">
            <span className="rounded bg-white/5 px-1 py-px text-[10px] text-neutral-400 max-md:text-[11px]">
              {OPERATION_KIND_LABEL[entry.kind]}
            </span>
            {entry.isMajor ? (
              <span className="rounded bg-amber-500/15 px-1 py-px text-[10px] text-amber-400 max-md:text-[11px]">重大</span>
            ) : null}
            {offset ? <span className="font-mono text-[10px] text-neutral-500 max-md:text-[11px]">{offset}</span> : null}
            {undone ? (
              <span className="rounded bg-white/5 px-1 py-px text-[10px] text-neutral-500 max-md:text-[11px]">
                {OPERATION_STATUS_LABEL.undone}
              </span>
            ) : null}
            <span className="ml-auto text-[10px] text-neutral-700 max-md:text-[11px]">{expanded ? '收起' : '详情'}</span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-neutral-300 max-md:text-xs">{entry.description}</p>
          <p className="text-[10px] text-neutral-600 max-md:text-[11px]">
            {formatLogTime(entry.createdAt)}
            {entry.scope.lineIds.length > 0 ? ` · 影响 ${entry.scope.lineIds.length} 行` : ''}
            {entry.scope.wordRefs.length > 0 ? ` · 影响 ${entry.scope.wordRefs.length} 字` : ''}
          </p>
        </button>
      </div>

      {expanded ? (
        <div className="mt-1.5 space-y-0.5 rounded bg-white/[0.03] px-2 py-1.5 pl-6 text-[10px] text-neutral-500">
          <p>
            原操作类型：<span className="text-neutral-400">{OPERATION_KIND_LABEL[entry.kind]}</span>
          </p>
          <p>
            影响范围：
            <span className="text-neutral-400">
              {describeScope(entry)}
            </span>
          </p>
          <p>
            原变化量：<span className="font-mono text-neutral-400">{describeDelta(entry.delta)}</span>
          </p>
          <p>
            当前状态：<span className="text-neutral-400">{OPERATION_STATUS_LABEL[entry.status]}</span>
          </p>
          {history.length > 0 ? (
            <p className="text-neutral-600">
              {history
                .map(
                  (event) =>
                    `于 ${formatLogTime(event.at)} ${event.type === 'undone' ? '撤销' : '恢复'}`,
                )
                .join(' / ')}
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

/** 把影响范围说成一句中文。 */
function describeScope(entry: OperationLogEntry): string {
  const parts: string[] = []
  if (entry.scope.lineIds.length > 0) parts.push(`${entry.scope.lineIds.length} 行`)
  if (entry.scope.wordRefs.length > 0) parts.push(`${entry.scope.wordRefs.length} 个字`)
  return parts.length > 0 ? parts.join('、') : '全篇 / 无具体行'
}

/** 把变化量渲染成可读文本。 */
function describeDelta(delta: OperationDelta): string {
  switch (delta.mode) {
    case 'offset':
      return formatOffset(delta.offsetMs)
    case 'absolute':
      return delta.values
        .map((value) => {
          const shown = value.timeMs === null ? '清空时间戳' : formatTimecode(value.timeMs)
          if (value.wordIndex === null) return `行 → ${shown}`
          // 字级记录优先显示词组文本（wordText 只用于展示，不参与回放）；
          // 老记录 / 其它来源没有这个字段，回退成"第 N 字"
          const target =
            value.wordText !== undefined && value.wordText !== ''
              ? `「${value.wordText}」`
              : `第 ${value.wordIndex + 1} 字`
          return `${target} → ${shown}`
        })
        .join('、')
    case 'clear-timestamps':
      return '清空时间戳'
    case 'none':
    default:
      return '无时间变化'
  }
}
