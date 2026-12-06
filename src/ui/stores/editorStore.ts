import { create } from 'zustand'
import {
  appendOperation,
  buildBaselineFromDocument,
  createLyricLine,
  createOperationLog,
  deriveVisibleLines,
  getEntry,
  getReplayedLineTime,
  getReplayedLineTimes,
  getReplayedWordTime,
  isRevertable,
  replayOperations,
  restoreEntries,
  undoByKind,
  undoEntries,
  undoLast,
  type LineTextOverride,
  type LyricDocument,
  type LyricLine,
  type OperationLog,
  type ReplayState,
  type WordSegment,
} from '@core'
import {
  deriveInitialWordTimes,
  resolveCutAnchor,
  WORD_CUT_DEFAULT_GAP_MS,
} from '@core/lyrics/wordTimes'
import { createDemoSession } from './demoSession'
import { useSettingsStore } from './settingsStore'
import { formatDuration, formatTimecode } from '../utils/format'
import type { EditorState, SelectionState } from './editorTypes'
import { lineIsMovable, selectVisibleLines } from './editorSelectors'
import { resolveSyncedLineTime } from './lineWordSync'

export type { LogTab, PlaybackState, SelectionState, ArchivedDisplay, LogViewState, LineTextPatch, EditorState } from './editorTypes'
export { selectVisibleLines, buildExportText, lineIsMovable, selectVisibleEntries } from './editorSelectors'

/**
 * 应用层状态（第一阶段为骨架）。
 *
 * 分层约定：
 * - 文档状态 `document`、操作日志 `log`、回放结果 `replay` 分开存放；
 * - 任何修改都先经过 core 的日志引擎，再由回放得到最新时间戳；
 * - UI 只读 `replay` 渲染时间轴与歌词块，不自行推算时间。
 */


/** 由日志与文档重新计算回放结果。 */
function computeReplay(document: LyricDocument, log: OperationLog): ReplayState {
  return replayOperations(log, buildBaselineFromDocument(document))
}

/**
 * 可见行索引（按 `replay` 对象缓存）。
 *
 * **为什么不能读 `document.lines`**：`document` 是导入时的基线，应用内切分
 * （`word-segments`）只把结果写进回放覆盖表，文档行的 `wordTimestamps` 仍是
 * 切分前的旧数组。拿它当「字级数量 / 字级下标 / 行文本」的边界，切分出来的字
 * 会被整批判越界，表现为「空格不落盘、拖字卡回弹、拖行块字卡不跟」。
 *
 * 所有写入口都必须经这里取可见行；`replay` 每次变更都是新对象，
 * `WeakMap` 随之失效，不会读到过期索引。
 */
const visibleLineIndexCache = new WeakMap<ReplayState, Map<string, LyricLine>>()

function visibleLineOf(
  document: LyricDocument,
  replay: ReplayState,
  lineId: string,
): LyricLine | undefined {
  let index = visibleLineIndexCache.get(replay)
  if (index === undefined) {
    index = new Map(deriveVisibleLines(document, replay).map((line) => [line.id, line]))
    visibleLineIndexCache.set(replay, index)
  }
  return index.get(lineId)
}

/**
 * 按"当前存在的行"对账选择里的行引用（纯函数）。
 *
 * **行已不存在才清，行还在就原样保留**：注意"未打轴"是合法状态而非无效状态，
 * 因此绝不因为一行没有时间戳就把它清掉。日志记录选择（`entryIds`）原样带过，
 * 是否清空由调用方决定（撤销 / 恢复后一律清空，见 {@link reconcileSelectionAfterUndo}）。
 *
 * 本函数只做"过滤"，不修复不变量：`lineIds` 非空而 `activeLineId` 为 `null`
 * 的修复由需要它的调用方（删除行）自行完成。
 *
 * @param selection 待对账的选择状态
 * @param existingIds 当前可见行的 ID 集合（判据 = 可见行，不是 `document.lines`）
 * @returns 过滤后的新选择状态
 */
export function reconcileLineFields(
  selection: SelectionState,
  existingIds: Set<string>,
): SelectionState {
  const lineIds = selection.lineIds.filter((id) => existingIds.has(id))
  const activeLineId =
    selection.activeLineId !== null && existingIds.has(selection.activeLineId)
      ? selection.activeLineId
      : null
  const anchorLineId =
    selection.anchorLineId !== null && existingIds.has(selection.anchorLineId)
      ? selection.anchorLineId
      : null
  // 多选字卡从属于活动行：行被清空 / 活动行被换掉时，旧的下标集合不再有归属
  const keepWordIndices =
    lineIds.length > 0 && activeLineId !== null && activeLineId === selection.activeLineId
  return {
    lineIds,
    activeLineId,
    anchorLineId,
    wordIndices: keepWordIndices ? selection.wordIndices : [],
    entryIds: selection.entryIds,
  }
}

/**
 * 在被删行附近挑选「最近剩余成员」。
 *
 * 判据 = 剩余成员在删除后可见行里的下标，距被删行原下标最近；
 * 同距取靠后（下一行优先，即删除后被顶上来的那一行）。若剩余成员在删除后的
 * 可见行里**全部找不到**，兜底取 `remaining` 的最后一项。
 *
 * @param remaining 删除后被删行之外仍选中的行 ID（调用方保证非空）
 * @param after 删除后的可见行
 * @param removedIndex 被删行在删除前可见行里的下标
 * @returns 选中的成员 ID
 */
function nearestRemainingId(remaining: string[], after: LyricLine[], removedIndex: number): string {
  const indexOf = new Map(after.map((line, index) => [line.id, index]))
  let best: string | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  let bestIndex = -1
  for (const id of remaining) {
    const index = indexOf.get(id)
    if (index === undefined) continue
    const distance = Math.abs(index - removedIndex)
    if (distance < bestDistance || (distance === bestDistance && index > bestIndex)) {
      best = id
      bestDistance = distance
      bestIndex = index
    }
  }
  return best ?? remaining[remaining.length - 1]
}

/**
 * 撤销 / 恢复后对账选择中的行引用。
 *
 * 撤销只改日志、不改文档，行本身不会凭空消失；这里只是防御性地把
 * `lineIds` / `activeLineId` / `anchorLineId` 与当前**可见行**对账：
 * **行已不存在才清，行还在就原样保留**。判据取 {@link deriveVisibleLines} 而非
 * `document.lines` —— 被删行仍留在 `document.lines` 里、只被 `removedLineIds` 过滤掉，
 * 用文档行做判据会把幽灵引用当成有效行放过去。
 * 日志记录选择（`entryIds`）是页签内的临时状态，撤销后一律清空。
 *
 * @param document 操作后的文档
 * @param replay 操作后的回放结果
 * @param selection 操作前的选择状态
 * @returns 对账后的新选择状态
 */
function reconcileSelectionAfterUndo(
  document: LyricDocument,
  replay: ReplayState,
  selection: SelectionState,
): SelectionState {
  const existing = new Set(deriveVisibleLines(document, replay).map((line) => line.id))
  return { ...reconcileLineFields(selection, existing), entryIds: [] }
}

/**
 * 读取一行"当前有效"的文本。
 *
 * 优先取回放覆盖层，覆盖层未写的字段回退到文档基线；两处都没有该行时返回 `null`。
 * 缺失字段统一归一为 `null`，让调用方拿到的是一个可直接写进 delta 的自包含快照。
 *
 * @param document 当前文档
 * @param replay 回放结果
 * @param lineId 行 ID
 * @returns 该行的有效文本，行不存在为 `null`
 */
function effectiveLineText(
  document: LyricDocument,
  replay: ReplayState,
  lineId: string,
): LineTextOverride | null {
  const line = document.lines.find((item) => item.id === lineId)
  const override = replay.lineTexts[lineId]
  if (line === undefined && override === undefined) return null
  return {
    text: override?.text ?? line?.text ?? '',
    translation:
      override?.translation !== undefined ? override.translation : (line?.translation ?? null),
    romanization:
      override?.romanization !== undefined ? override.romanization : (line?.romanization ?? null),
    comment: override?.comment !== undefined ? override.comment : (line?.comment ?? null),
  }
}

/** 新建行与锚点行之间的默认时间间隔（毫秒）。 */
const INSERT_LINE_GAP_MS = 2000

/**
 * 推算新建行的初始时间戳。
 *
 * 锚点行的取值一律走 {@link getReplayedLineTimes}，不读 `document.lines` 的原始字段：
 * 基线里存的是导入时的原值，用户拖动 / 微调后的当前值在回放层。
 * "下一可见行"同样取自 {@link deriveVisibleLines}，与歌词列表面板的显示顺序同源
 * （列表渲染的就是可见行，用 `document.lines` 的下标会与看到的顺序错位）。
 *
 * 规则与边界：
 * - 锚点未打轴 → 新行也不打轴
 * - 锚点之后没有可见行、或那一行未打轴 → 锚点末个时间戳 + 2000
 * - 间隔 ≥ 2000 → 锚点末个时间戳 + 2000
 * - 间隔 ≤ 0 → 锚点末个时间戳（唯一允许与锚点相同的兜底）
 * - 间隔 = 1 → **不打轴**。时间戳是整数毫秒，`anchorLast + 1` 恒等于下一行的时间戳，
 *   取任一端点都必然与相邻行相同，从而在"导出 → 双语预设重导入"时被合并掉；
 *   这个间隔下不存在合法整数解，因此宁可让它保持未打轴。真实数据里几乎触发不到
 *   （手工打不出 1ms 间隔），这条分支的意义是保证规则在全输入域下自洽。
 * - 其余（2 ≤ 间隔 < 2000，且间隔为奇数 ≥ 3）→ 锚点末个时间戳 + floor(间隔 / 2)
 *
 * @param document 当前文档
 * @param replay 回放结果
 * @param anchorLineId 锚点行 ID
 * @returns 新行时间戳（毫秒）；`null` 表示不打轴
 */
function inferInitialTimeMs(
  document: LyricDocument,
  replay: ReplayState,
  anchorLineId: string,
): number | null {
  const visible = deriveVisibleLines(document, replay)
  const anchorIndex = visible.findIndex((line) => line.id === anchorLineId)
  if (anchorIndex < 0) return null

  const anchorTimes = getReplayedLineTimes(replay, anchorLineId)
  if (anchorTimes.length === 0) return null
  const anchorLast = anchorTimes[anchorTimes.length - 1]

  const nextLine = visible[anchorIndex + 1]
  const nextTimes = nextLine === undefined ? [] : getReplayedLineTimes(replay, nextLine.id)
  if (nextTimes.length === 0) return anchorLast + INSERT_LINE_GAP_MS

  const gap = nextTimes[0] - anchorLast
  if (gap >= INSERT_LINE_GAP_MS) return anchorLast + INSERT_LINE_GAP_MS
  if (gap <= 0) return anchorLast
  if (gap === 1) return null
  return anchorLast + Math.floor(gap / 2)
}

const demo = createDemoSession()

/**
 * 行级选区的**唯一写入口**（字级从属于行级）。
 *
 * `selection` 与 `wordCursor` 原先是两个独立可写状态，任何入口都能只改其一，
 * 于是能出现「行未选中、字级游标却指着某字」这种无法定义的状态。这里把二者
 * 放在同一次计算里：字级游标只是活动行的一个下标，活动行没有字级（或字级时间
 * 已被清空）时一律为 `null`。
 *
 * @param state 当前状态（读取 selection / document / replay）
 * @param lineIds 选中行 ID（保序）
 * @param activeLineId 活动行 ID（`null` = 无活动行）
 * @param anchorLineId 锚点行 ID（`null` = 无锚点）
 * @param wordIndex 期望落到的字下标（越界夹到末字；缺省 / 非法为 0）
 * @param wordIndices 多选字下标集合（缺省 = `[wordIndex]`；会自动过滤、去重、升序）
 * @returns 可直接 `set(...)` 的部分状态（selection + wordCursor）
 */
export function commitLineSelection(
  state: EditorState,
  lineIds: string[],
  activeLineId: string | null,
  anchorLineId: string | null,
  wordIndex?: number,
  wordIndices?: readonly number[],
): Pick<EditorState, 'selection' | 'wordCursor'> {
  const selection: SelectionState = {
    ...state.selection,
    lineIds,
    activeLineId,
    anchorLineId,
    wordIndices: [],
  }
  if (activeLineId === null) return { selection, wordCursor: null }
  // 字级边界取可见行：行模型里没有「应用内切分」的结果（切分只写回放覆盖表），
  // 用 document 行会让切分出来的字级被当成 0 个字，游标永远落不下来。
  const line = visibleLineOf(state.document, state.replay, activeLineId)
  const wordCount = line === undefined ? 0 : line.wordTimestamps.length
  // 「有字级」= 该行确实有字级时间；只切分、时间被 clearLineTime 清空的行不落游标
  const hasWordTime =
    line !== undefined &&
    wordCount > 0 &&
    line.wordTimestamps.some(
      (_, index) => getReplayedWordTime(state.replay, activeLineId, index) !== null,
    )
  if (!hasWordTime) return { selection, wordCursor: null }
  const index =
    wordIndex !== undefined && Number.isInteger(wordIndex) && wordIndex >= 0
      ? Math.min(wordIndex, wordCount - 1)
      : 0
  // 缺省口径：指定了单字 → `[wordIndex]`；未指定 → 空集合（非多选态）
  let normalized =
    wordIndices === undefined
      ? wordIndex === undefined
        ? []
        : [index]
      : normalizeWordIndices(wordIndices, wordCount)
  // 显式传入集合时，游标必须落在集合内（不变量「非空 ⇒ 含 cursor」）
  if (wordIndices !== undefined && !normalized.includes(index)) {
    normalized = [...normalized, index].sort((a, b) => a - b)
  }
  return {
    selection: { ...selection, wordIndices: normalized },
    wordCursor: { lineId: activeLineId, wordIndex: index },
  }
}

/**
 * 归一化多选字下标：过滤非整数 / 越界 → 去重 → 升序。
 *
 * @param indices 原始下标集合
 * @param wordCount 活动行当前的字级数量（越界上界）
 * @returns 可直接写进 selection 的合法集合
 */
function normalizeWordIndices(indices: readonly number[], wordCount: number): number[] {
  const unique = new Set<number>()
  for (const value of indices) {
    if (Number.isInteger(value) && value >= 0 && value < wordCount) unique.add(value)
  }
  return [...unique].sort((a, b) => a - b)
}

/**
 * 同一行内多选字卡的**模块级写入口**（不是 store action，不进 `EditorState`）。
 *
 * 交互层与测试共用：把集合交给唯一的派生入口 {@link commitLineSelection}，
 * 游标落在集合首字，保证「集合非空 ⇒ 含 cursor」。集合为空时清空字级游标。
 *
 * @param lineId 目标行 ID
 * @param wordIndices 目标字下标集合（内部会过滤越界 / 重复）
 */
export function setWordSelection(lineId: string, wordIndices: readonly number[]): void {
  const state = useEditorStore.getState()
  const line = visibleLineOf(state.document, state.replay, lineId)
  if (line === undefined) return
  const normalized = normalizeWordIndices(wordIndices, line.wordTimestamps.length)
  if (normalized.length === 0) {
    state.setWordCursor(null)
    return
  }
  const lineSelected = state.selection.lineIds.includes(lineId)
  useEditorStore.setState(
    commitLineSelection(
      state,
      lineSelected ? state.selection.lineIds : [lineId],
      lineId,
      lineSelected ? state.selection.anchorLineId : lineId,
      normalized[0],
      normalized,
    ),
  )
}

/**
 * 字级游标的只读派生：只认「游标属于当前活动行」的那一份。
 *
 * 视图一律经此读取，不再各自拼 `{ lineId, wordIndex }`；
 * 历史上残留在别的行的游标不会渲染成幽灵高亮。
 *
 * @param state 编辑器状态
 * @returns 属于活动行的字级游标，否则 `null`
 */
export function selectWordCursor(state: EditorState): EditorState['wordCursor'] {
  const cursor = state.wordCursor
  if (cursor === null) return null
  return cursor.lineId === state.selection.activeLineId ? cursor : null
}

export const useEditorStore = create<EditorState>()((set, get) => ({
  document: demo.document,
  log: demo.log,
  replay: computeReplay(demo.document, demo.log),
  issues: [],
  audioAsset: null,
  playback: { isPlaying: false, playheadMs: 0, rate: 1, volume: 1 },
  selection: { lineIds: [], activeLineId: null, anchorLineId: null, entryIds: [], wordIndices: [] },
  wordCursor: null,
  logView: { tab: 'all', filter: {}, archivedDisplay: 'thin', expandedEntryIds: [], focusEntryId: null },
  // 重做栈只存在于内存：刷新 / 导入 / 恢复会话都会让旧 id 失效，组件侧另有防御
  redoEntryIds: [],
  notice: null,

  clearNotice: () => set({ notice: null }),

  importDocument: (document, sourceName, issues = []) => {
    const log = appendOperation(createOperationLog(document.id), {
      kind: 'import',
      // 空范围表示"整篇文档"，逐行罗列没有意义
      scope: { lineIds: [], wordRefs: [], timeRange: null },
      delta: { mode: 'none' },
      description: `导入 ${sourceName}（${document.lines.length} 行）`,
      baseVersion: document.version,
    })
    const replay = computeReplay(document, log)
    // 音频与歌词是两个独立维度：导入歌词不卸载已加载的音频，
    // 只把音频引用接到新文档上，维持 `document.audioRef === audioAsset?.id` 不变式
    const audioRef = get().audioAsset?.id ?? null
    // 导入后默认选中第一可见行：创作者导入后的第一件事就是打轴，
    // 没有选中就看不出从哪里开始（可见行语义见 selectVisibleLines）
    const firstVisibleId = selectVisibleLines(document, replay)[0]?.id ?? null
    set({
      document: { ...document, audioRef },
      log,
      replay,
      issues,
      selection: {
        lineIds: firstVisibleId === null ? [] : [firstVisibleId],
        activeLineId: firstVisibleId,
        // 导入默认选中第一可见行，锚点与激活行同值
        anchorLineId: firstVisibleId,
        entryIds: [],
        wordIndices: [],
      },
      // 换文档 = 换文本流，旧游标的行 / 下标一律失效
      wordCursor: null,
      logView: { tab: 'all', filter: {}, archivedDisplay: 'thin', expandedEntryIds: [], focusEntryId: null },
      // 新日志里不存在旧条目，重做栈整体作废
      redoEntryIds: [],
    })
  },

  attachAudio: (asset) => {
    const { document, log } = get()
    if (asset === null) {
      // 卸载音频不是"导入"，不写日志；只解除文档对资产的引用
      set({
        audioAsset: null,
        document: { ...document, audioRef: null, updatedAt: Date.now() },
      })
      return
    }
    // 音频引用不参与时间戳回放，属于文档级引用，直接改写。
    // 加载音频与导入 LRC 同规格留痕：kind 复用 'import'（仅记录、不可撤销）
    const nextLog = appendOperation(log, {
      kind: 'import',
      scope: { lineIds: [], wordRefs: [], timeRange: null },
      delta: { mode: 'none' },
      description: `导入音频 ${asset.source.name}（${formatDuration(asset.durationMs)}）`,
      baseVersion: document.version,
    })
    set({
      audioAsset: asset,
      log: nextLog,
      replay: computeReplay(document, nextLog),
      document: { ...document, audioRef: asset.id, updatedAt: Date.now() },
    })
  },

  hydrateFromSession: ({ document, log, settings, audioAsset }) => {
    // 恢复是"装回快照"，不是一次编辑：不写日志、不选中、播放头归零
    set({
      document,
      log,
      replay: computeReplay(document, log),
      audioAsset,
      selection: { lineIds: [], activeLineId: null, anchorLineId: null, entryIds: [], wordIndices: [] },
      wordCursor: null,
      // 恢复出来的日志与旧重做栈没有对应关系
      redoEntryIds: [],
      playback: { ...get().playback, isPlaying: false, playheadMs: 0 },
    })
    useSettingsStore.getState().hydrate(settings)
  },

  nudgeLine: (lineId, deltaMs) => {
    if (!Number.isFinite(deltaMs) || deltaMs === 0) return
    const { document, replay, log } = get()
    // 可见行：应用内切分只写回放覆盖表，document 行的字级数组仍是切分前的旧值。
    // 用旧数组会漏掉全部切分字卡，表现为「行级移了、字卡原地不动」。
    const line = visibleLineOf(document, replay, lineId)
    if (line === undefined) return
    const text = effectiveLineText(document, replay, lineId)?.text ?? line.text
    const next = appendOperation(log, {
      kind: 'manual-nudge',
      scope: {
        lineIds: [lineId],
        // 带上全部字级下标：回放时字级与行级同加 offsetMs，相对间距不变
        wordRefs: line.wordTimestamps.map((_, wordIndex) => ({ lineId, wordIndex })),
        timeRange: null,
      },
      delta: { mode: 'offset', offsetMs: deltaMs },
      description: `手动微调「${text}」（${deltaMs > 0 ? '+' : ''}${deltaMs}ms）`,
      baseVersion: document.version,
    })
    set({ log: next, replay: computeReplay(document, next) })
  },

  stampLine: (lineId, timeMs) => {
    if (!Number.isFinite(timeMs) || timeMs < 0) return
    const { document, replay, log } = get()
    // 取可见行只为拿到有效文本（切分 / 编辑后的行文本可能已被覆盖）
    const line = visibleLineOf(document, replay, lineId)
    if (line === undefined) return
    const text = effectiveLineText(document, replay, lineId)?.text ?? line.text
    const landedMs = Math.round(timeMs)
    const next = appendOperation(log, {
      kind: 'manual-timestamp',
      // 未打轴行的字级时间戳本来就不存在，没有可联动的内容
      scope: { lineIds: [lineId], wordRefs: [], timeRange: null },
      delta: { mode: 'absolute', values: [{ lineId, wordIndex: null, timeMs: landedMs }] },
      description: `手动打轴「${text}」（${formatTimecode(landedMs)}）`,
      baseVersion: document.version,
    })
    set({ log: next, replay: computeReplay(document, next) })
  },

  placeVirtualLineTime: (lineId, startMs) => {
    if (!Number.isFinite(startMs) || startMs < 0) return
    const { document, replay, log } = get()
    const line = visibleLineOf(document, replay, lineId)
    if (line === undefined) return
    const text = effectiveLineText(document, replay, lineId)?.text ?? line.text
    const landedMs = Math.round(startMs)
    // 虚拟卡的视觉起点来自 resolveWordVirtualTimes（行级起点 + i × 间隔）；
    // 落定后按同一间隔补成真实字级，已打轴的字保持原值不动。
    const values: Array<{ lineId: string; wordIndex: number | null; timeMs: number }> = [
      { lineId, wordIndex: null, timeMs: landedMs },
    ]
    const wordRefs: Array<{ lineId: string; wordIndex: number }> = []
    line.wordTimestamps.forEach((_, wordIndex) => {
      if (getReplayedWordTime(replay, lineId, wordIndex) !== null) return
      wordRefs.push({ lineId, wordIndex })
      values.push({ lineId, wordIndex, timeMs: landedMs + wordIndex * WORD_CUT_DEFAULT_GAP_MS })
    })
    const next = appendOperation(log, {
      kind: 'manual-timestamp',
      scope: { lineIds: [lineId], wordRefs, timeRange: null },
      delta: { mode: 'absolute', values },
      description: `虚拟块落定「${text}」（${formatTimecode(landedMs)}${
        wordRefs.length > 0 ? `，补 ${wordRefs.length} 个字级` : ''
      }）`,
      baseVersion: document.version,
    })
    set({ log: next, replay: computeReplay(document, next) })
  },

  stampWordAt: (lineId, wordIndex, timeMs) => {
    if (!Number.isFinite(timeMs) || timeMs < 0) return
    if (!Number.isInteger(wordIndex) || wordIndex < 0) return
    const { document, replay, log } = get()
    // 可见行 = 渲染与回放的真源；document 行在「应用内切分」后仍是切分前的字级数组
    const line = visibleLineOf(document, replay, lineId)
    if (line === undefined) return
    // 越界下标静默拒绝：游标可能因切分被改写而失效
    if (wordIndex >= line.wordTimestamps.length) return
    const landedMs = Math.round(timeMs)
    const values: Array<{ lineId: string; wordIndex: number | null; timeMs: number }> = [
      { lineId, wordIndex, timeMs: landedMs },
    ]
    // 行级统一由「全部字级的最小值」派生：不再只认首字。
    // 同一条 absolute 日志写入行级，保证「行级 + 字级」一步撤销一起回退。
    const currentLineTime = getReplayedLineTime(replay, lineId)
    const syncedLineTime = resolveSyncedLineTime(
      currentLineTime,
      line.wordTimestamps.map((_, index) => getReplayedWordTime(replay, lineId, index)),
      [{ wordIndex, timeMs: landedMs }],
    )
    if (syncedLineTime !== null && syncedLineTime !== currentLineTime) {
      values.push({ lineId, wordIndex: null, timeMs: syncedLineTime })
    }
    const next = appendOperation(log, {
      kind: 'word-timestamp',
      scope: {
        lineIds: [lineId],
        wordRefs: [{ lineId, wordIndex }],
        timeRange: null,
      },
      delta: { mode: 'absolute', values },
      description: `字级打轴「${line.text}」第 ${wordIndex + 1} 字（${formatTimecode(landedMs)}）`,
      baseVersion: document.version,
    })
    const nextIndex = wordIndex + 1
    const nextReplay = computeReplay(document, next)
    const current = get()
    // 游标统一走行级写入口派生：把「打完这次」的 replay 当作当前状态，行级才认得出字级
    const derived =
      current.selection.activeLineId === lineId
        ? commitLineSelection(
            { ...current, replay: nextReplay },
            current.selection.lineIds,
            lineId,
            current.selection.anchorLineId,
            nextIndex,
          )
        : undefined
    set({
      log: next,
      replay: nextReplay,
      ...derived,
      // 游标顺延一个字；本行打完 → null，由命令层决定换行还是回到整行打轴
      ...(current.selection.activeLineId === lineId && nextIndex >= line.wordTimestamps.length
        ? { wordCursor: null }
        : {}),
    })
  },

  setLineStartWithPush: (lineId, newStartMs) => {
    if (!Number.isFinite(newStartMs) || newStartMs < 0) return
    const { document, log, replay } = get()
    // 被推平的字卡同样以可见行为准（切分结果只在回放层）
    const line = visibleLineOf(document, replay, lineId)
    if (line === undefined) return
    const landedMs = Math.round(newStartMs)
    // 被越过的字卡：时间早于新行首，绝对定位下会落到块左缘之外
    const pushedWordIndexes = line.wordTimestamps
      .map((_, wordIndex) => wordIndex)
      .filter((wordIndex) => {
        const wordTimeMs = getReplayedWordTime(replay, lineId, wordIndex)
        return wordTimeMs !== null && wordTimeMs < landedMs
      })
    if (pushedWordIndexes.length === 0) {
      get().stampLine(lineId, landedMs)
      return
    }
    // 行级项与被推平的字级项必须同属一条 absolute：撤销一步即全部复原
    const values = [
      { lineId, wordIndex: null, timeMs: landedMs },
      ...pushedWordIndexes.map((wordIndex) => ({ lineId, wordIndex, timeMs: landedMs })),
    ]
    const next = appendOperation(log, {
      kind: 'manual-timestamp',
      scope: {
        lineIds: [lineId],
        wordRefs: pushedWordIndexes.map((wordIndex) => ({ lineId, wordIndex })),
        timeRange: null,
      },
      delta: { mode: 'absolute', values },
      description: `行首拖动「${line.text}」（${formatTimecode(landedMs)}，推平 ${pushedWordIndexes.length} 个字卡）`,
      baseVersion: document.version,
    })
    set({ log: next, replay: computeReplay(document, next) })
  },

  moveLinesByOffset: (lineIds, deltaMs) => {
    if (!Number.isFinite(deltaMs) || deltaMs === 0) return
    const { document, replay, log } = get()
    const idSet = new Set(lineIds)
    // 参与集 = 选中 ∩ 可平移（可平移定义见 lineIsMovable：未删 且 已打轴），
    // 按可见行顺序（顺序稳定、日志可读）。
    // 这是数据安全的最后一道防线：入口层（拖动 / nudgeSelection）已拒绝混合集合，
    // 这里对绕过入口的调用再过滤一次，防止未打轴行落一条空转的 offset 脏日志。
    const participants = deriveVisibleLines(document, replay).filter(
      (line) => idSet.has(line.id) && lineIsMovable(replay, line.id),
    )
    if (participants.length === 0) return
    // 单成员：走单块口径，与既有单块拖动 / 方向键微调逐字段一致
    if (participants.length === 1) {
      get().nudgeLine(participants[0].id, deltaMs)
      return
    }
    const wordRefs = participants.flatMap((line) =>
      line.wordTimestamps.map((_, wordIndex) => ({ lineId: line.id, wordIndex })),
    )
    const next = appendOperation(log, {
      kind: 'selection-offset',
      scope: { lineIds: participants.map((line) => line.id), wordRefs, timeRange: null },
      delta: { mode: 'offset', offsetMs: deltaMs },
      description: `多选移动：${participants.length} 行（${deltaMs > 0 ? '+' : ''}${deltaMs}ms）`,
      baseVersion: document.version,
    })
    set({ log: next, replay: computeReplay(document, next) })
  },

  swapLineText: (lineIdA, lineIdB) => {
    if (lineIdA === lineIdB) return
    const { document, log, replay } = get()
    const textA = effectiveLineText(document, replay, lineIdA)
    const textB = effectiveLineText(document, replay, lineIdB)
    if (textA === null || textB === null) return
    // 行级时间戳刻意不动：两行的时间留在各自槽位，只有文字互换
    const next = appendOperation(log, {
      kind: 'swap-line-text',
      scope: { lineIds: [lineIdA, lineIdB], wordRefs: [], timeRange: null },
      delta: {
        mode: 'line-text',
        values: [
          { lineId: lineIdA, ...textB, clearWordTimestamps: true },
          { lineId: lineIdB, ...textA, clearWordTimestamps: true },
        ],
      },
      description: `交换「${textA.text}」与「${textB.text}」`,
      baseVersion: document.version,
    })
    set({ log: next, replay: computeReplay(document, next) })
  },

  editLineText: (lineId, patch) => {
    const { document, log, replay } = get()
    const current = effectiveLineText(document, replay, lineId)
    if (current === null) return
    // 逐字段合并成"全量替换"值：未提供的字段保持原值，显式 null 才清空
    const merged: LineTextOverride = {
      text: patch.text ?? current.text,
      translation: patch.translation !== undefined ? patch.translation : current.translation,
      romanization: patch.romanization !== undefined ? patch.romanization : current.romanization,
      comment: patch.comment !== undefined ? patch.comment : current.comment,
    }
    // 只有正文真的变了才清字级：改翻译 / 罗马音 / 注释时字级仍然有效
    const textChanged = merged.text !== current.text
    const next = appendOperation(log, {
      kind: 'text-edit',
      scope: { lineIds: [lineId], wordRefs: [], timeRange: null },
      delta: {
        mode: 'line-text',
        values: [{ lineId, ...merged, clearWordTimestamps: textChanged }],
      },
      description: `编辑「${current.text}」的文本`,
      baseVersion: document.version,
    })
    set({ log: next, replay: computeReplay(document, next) })
  },

  setWordTimestamps: (lineId, values) => {
    const { document, replay, log } = get()
    // 可见行：被删除的行不能再写日志（document 里仍留着它）
    const line = visibleLineOf(document, replay, lineId)
    if (line === undefined) return null
    // 内部一律整数毫秒：只收有限、非负的值，逐项四舍五入
    const changes = values
      .filter((value) => Number.isFinite(value.timeMs) && value.timeMs >= 0)
      .map((value) => ({
        lineId,
        wordIndex: value.wordIndex,
        timeMs: Math.round(value.timeMs),
        wordText: value.wordText,
      }))
    if (changes.length === 0) return null
    // 行级统一由「全部字级的最小值」派生：全量 changes 一起算，不再只看首字。
    const currentLineTime = getReplayedLineTime(replay, lineId)
    const syncedLineTime = resolveSyncedLineTime(
      currentLineTime,
      line.wordTimestamps.map((_, index) => getReplayedWordTime(replay, lineId, index)),
      changes,
    )
    const syncedLineValueMs =
      syncedLineTime !== null && syncedLineTime !== currentLineTime ? syncedLineTime : null
    const absoluteValues =
      syncedLineValueMs === null
        ? changes
        : [...changes, { lineId, wordIndex: null, timeMs: syncedLineValueMs }]
    const next = appendOperation(log, {
      kind: 'word-timestamp',
      scope: {
        lineIds: [lineId],
        wordRefs: changes.map((value) => ({ lineId, wordIndex: value.wordIndex })),
        timeRange: null,
      },
      delta: { mode: 'absolute', values: absoluteValues },
      description:
        syncedLineValueMs === null
          ? `字级微调「${line.text}」（${changes.length} 处）`
          : `字级微调并拉齐行头「${line.text}」（${changes.length} 处）`,
      baseVersion: document.version,
    })
    set({ log: next, replay: computeReplay(document, next) })
    return syncedLineValueMs
  },

  nudgeWordsByOffset: (lineId, wordIndices, deltaMs) => {
    if (!Number.isFinite(deltaMs)) return
    // 内部一律整数毫秒
    const offsetMs = Math.round(deltaMs)
    if (offsetMs === 0) return
    const { document, replay, log } = get()
    // 字级下标上界同样取可见行：否则切分出来的字会全部被判越界，拖动被静默丢弃
    const line = visibleLineOf(document, replay, lineId)
    if (line === undefined) return
    // 去重 + 剔除越界下标 + 剔除当前无回放时间的字（未打轴的字不参与平移）
    const validIndices = Array.from(new Set(wordIndices))
      .filter((index) => Number.isInteger(index) && index >= 0 && index < line.wordTimestamps.length)
      .filter((index) => getReplayedWordTime(replay, lineId, index) !== null)
    if (validIndices.length === 0) return
    const currentLineTime = getReplayedLineTime(replay, lineId)
    // 本次平移后的完整预测：被拖的字按 offset 前进，其余字保持原值。
    const predicted = validIndices.flatMap((index) => {
      const originalTime = getReplayedWordTime(replay, lineId, index)
      return originalTime === null ? [] : [{ wordIndex: index, timeMs: originalTime + offsetMs }]
    })
    const syncedLineTime = resolveSyncedLineTime(
      currentLineTime,
      line.wordTimestamps.map((_, index) => getReplayedWordTime(replay, lineId, index)),
      predicted,
    )
    const syncedLineValueMs =
      syncedLineTime !== null && syncedLineTime !== currentLineTime ? syncedLineTime : null
    const next =
      syncedLineValueMs !== null
        ? appendOperation(log, {
            kind: 'word-timestamp',
            scope: {
              lineIds: [lineId],
              wordRefs: validIndices.map((wordIndex) => ({ lineId, wordIndex })),
              timeRange: null,
            },
            delta: {
              mode: 'absolute',
              values: [
                // wordIndex === null 是 core 契约里的"行级时间戳"
                { lineId, wordIndex: null, timeMs: syncedLineValueMs },
                ...predicted.map((value) => ({ lineId, ...value })),
              ],
            },
            description: `字级平移并拉齐行头「${line.text}」（${offsetMs > 0 ? '+' : ''}${offsetMs}ms）`,
            baseVersion: document.version,
          })
        : appendOperation(log, {
            kind: 'word-timestamp',
            // lineIds 留空：行级不参与本次 offset
            scope: {
              lineIds: [],
              wordRefs: validIndices.map((wordIndex) => ({ lineId, wordIndex })),
              timeRange: null,
            },
            delta: { mode: 'offset', offsetMs },
            description: `字级平移「${line.text}」（${validIndices.length}字，${offsetMs > 0 ? '+' : ''}${offsetMs}ms）`,
            baseVersion: document.version,
          })
    set({ log: next, replay: computeReplay(document, next) })
  },

  setLineTime: (lineId, timeMs) => {
    if (!Number.isFinite(timeMs) || timeMs < 0) return
    const { document, replay, log } = get()
    // wordRefs 取可见行：切分出的字也要出现在日志范围内
    const line = visibleLineOf(document, replay, lineId)
    if (line === undefined) return
    const landedMs = Math.round(timeMs)
    const current = getReplayedLineTime(replay, lineId)
    // 与当前回放值相同就不写日志，避免"点开保存又原样存回"产生噪声记录
    if (current === landedMs) return
    const wordRefs = line.wordTimestamps.map((_, wordIndex) => ({ lineId, wordIndex }))
    const next =
      current === null
        ? appendOperation(log, {
            kind: 'manual-timestamp',
            // 未打轴行的字级时间本来就不存在，没有可联动的内容（与 stampLine 同口径）
            scope: { lineIds: [lineId], wordRefs: [], timeRange: null },
            delta: { mode: 'absolute', values: [{ lineId, wordIndex: null, timeMs: landedMs }] },
            description: `手动打轴「${line.text}」（${formatTimecode(landedMs)}）`,
            baseVersion: document.version,
          })
        : appendOperation(log, {
            kind: 'manual-timestamp',
            // 已打轴：用 offset 表达，字级随行级同加同一偏移、保持相对间距
            scope: { lineIds: [lineId], wordRefs, timeRange: null },
            delta: { mode: 'offset', offsetMs: landedMs - current },
            description: `手动改行时间「${line.text}」（${formatTimecode(landedMs)}）`,
            baseVersion: document.version,
          })
    set({ log: next, replay: computeReplay(document, next) })
  },

  clearLineTime: (lineId) => {
    const { document, replay, log } = get()
    const current = getReplayedLineTime(replay, lineId)
    if (current === null) return
    const line = visibleLineOf(document, replay, lineId)
    if (line === undefined) return
    // 带上全部字级：清空要连字级时间一起删，但 scope 里的 wordRefs 不参与删除判定，
    // 只用于日志展示"这一行的哪些字受影响"
    const wordRefs = line.wordTimestamps.map((_, wordIndex) => ({ lineId, wordIndex }))
    const next = appendOperation(log, {
      kind: 'manual-timestamp',
      scope: { lineIds: [lineId], wordRefs, timeRange: null },
      delta: { mode: 'clear-timestamps' },
      description: `清空时间戳「${line.text}」`,
      baseVersion: document.version,
    })
    set({ log: next, replay: computeReplay(document, next) })
  },

  commitWordSegments: (lineId, segments, opts) => {
    const { document, replay, log } = get()
    // 可见行：被删除的行不能再切分（document 里仍留着它）
    const line = visibleLineOf(document, replay, lineId)
    if (line === undefined) return { ok: false, reason: 'line-not-found' }
    if (segments.length === 0) return { ok: false }
    // 调用方自带时间时先校验：长度对不上或含非法值都整笔拒绝，不写日志
    const customTimes = opts?.times
    if (
      customTimes !== undefined &&
      (customTimes.length !== segments.length ||
        customTimes.some((time) => !Number.isFinite(time) || time < 0))
    ) {
      return { ok: false, reason: 'invalid-times' }
    }
    const anchor = resolveCutAnchor(
      getReplayedLineTime(replay, lineId),
      getReplayedWordTime(replay, lineId, 0),
      opts?.placementStartMs ?? null,
    )
    if (anchor === null) return { ok: false, reason: 'no-anchor' }
    // 深拷贝：segments 可能来自弹窗内部态，落盘后不能再被外部改动
    const storedSegments: WordSegment[] = segments.map((segment) => ({
      start: segment.start,
      end: segment.end,
      text: segment.text,
    }))
    // 锚点本来就是行级时间时不重写行级；来自首字 / 占位时才补
    const lineTimeMs = anchor.source === 'line' ? undefined : anchor.anchorMs
    const next = appendOperation(log, {
      kind: 'word-segments',
      scope: {
        lineIds: [lineId],
        wordRefs: storedSegments.map((_, wordIndex) => ({ lineId, wordIndex })),
        timeRange: null,
      },
      delta: {
        mode: 'word-segments',
        segments: storedSegments,
        times:
          customTimes === undefined
            ? deriveInitialWordTimes(anchor.anchorMs, storedSegments.length)
            : [...customTimes],
        ...(lineTimeMs === undefined ? {} : { lineTimeMs }),
      },
      description: `切分字块「${effectiveLineText(document, replay, lineId)?.text ?? line.text}」（${storedSegments.length} 块）`,
      baseVersion: document.version,
    })
    set({ log: next, replay: computeReplay(document, next) })
    return { ok: true }
  },

  removeLine: (lineId) => {
    const { document, log, replay, selection } = get()
    const current = effectiveLineText(document, replay, lineId)
    if (current === null) return
    const next = appendOperation(log, {
      kind: 'remove-line',
      scope: { lineIds: [lineId], wordRefs: [], timeRange: null },
      delta: { mode: 'remove-line' },
      description: `删除行「${current.text}」`,
      baseVersion: document.version,
    })
    const nextReplay = computeReplay(document, next)

    // 选中态漂移：被删的行仍留在 document.lines 里（只是被 removedLineIds 过滤掉），
    // 存量引用（lineIds / activeLineId / anchorLineId）会指向列表里根本不存在的行。
    // 三条路径统一收口：
    // - 删除的行在选中集里 → 先把它移出，必要时为 activeLineId 挑「最近剩余成员」；
    // - 所有引用一律过 reconcileLineFields 过滤（判据用可见行）；
    // - 修复「lineIds 非空但 activeLineId 为 null」的不变量；
    // - anchor 指向被删行时，重置为解决后的 activeLineId（见裁决 5）。
    const wasSelected = selection.lineIds.includes(lineId)
    const anchorTargeted = selection.anchorLineId === lineId

    let draft = selection
    if (wasSelected) {
      const remaining = selection.lineIds.filter((id) => id !== lineId)
      if (remaining.length > 0) {
        const before = deriveVisibleLines(document, replay)
        const removedIndex = before.findIndex((line) => line.id === lineId)
        const after = deriveVisibleLines(document, nextReplay)
        // 被删的恰是当前激活行 → 落到最近剩余成员；否则激活行原样保留
        const activeLineId =
          selection.activeLineId !== null && remaining.includes(selection.activeLineId)
            ? selection.activeLineId
            : nearestRemainingId(remaining, after, removedIndex)
        draft = { ...selection, lineIds: remaining, activeLineId }
      } else {
        // 选中集只剩这一行，删掉后整组清空（合法「无选中」）
        draft = { ...selection, lineIds: [], activeLineId: null }
      }
    }

    const visibleIds = new Set(deriveVisibleLines(document, nextReplay).map((line) => line.id))
    let nextSelection = reconcileLineFields(draft, visibleIds)
    // 不变量：lineIds 非空 ⇒ activeLineId 非空。不允许出现「lineIds 非空但 active 为 null」
    if (nextSelection.lineIds.length > 0 && nextSelection.activeLineId === null) {
      nextSelection = {
        ...nextSelection,
        activeLineId: nextSelection.lineIds[nextSelection.lineIds.length - 1],
      }
    }
    // 裁决 5：anchor 指向被删行 → 重置为解决后的 activeLineId（可能为 null）
    if (anchorTargeted) {
      nextSelection = { ...nextSelection, anchorLineId: nextSelection.activeLineId }
    }

    set({ log: next, replay: nextReplay, selection: nextSelection })
  },

  removeLines: (lineIds) => {
    const { document, log, replay, selection } = get()
    const visible = deriveVisibleLines(document, replay)
    // 0 态：去重 ∩ 可见行后为空 → 静默返回。
    // 判据刻意用"可见"而非单行 removeLine 的 effectiveLineText —— 见接口注释：
    // 一条 remove-line 的 scope.lineIds 不能含无效行（已删 / 不存在的行）。
    const visibleSet = new Set(visible.map((line) => line.id))
    const targetSet = new Set(lineIds.filter((id) => visibleSet.has(id)))
    if (targetSet.size === 0) return
    // 按可见行顺序排列：日志可读
    const targets = visible.filter((line) => targetSet.has(line.id)).map((line) => line.id)

    // ≥1 态：一条 remove-line 删（选中集的）行，回放循环 scope.lineIds，一次撤销整组复原。
    const next = appendOperation(log, {
      kind: 'remove-line',
      scope: { lineIds: targets, wordRefs: [], timeRange: null },
      delta: { mode: 'remove-line' },
      description: `删除 ${targets.length} 行`,
      baseVersion: document.version,
    })
    const nextReplay = computeReplay(document, next)

    // 落点固定为「直接无选中」：删的是整个选区，删完选区必为空，
    // 故三字段一次性全清，与点背景清空（clearLineSelection）的"无选中"定义逐字段一致。
    // 多选删除**不模仿** removeLine 的"挑最近剩余"收口 —— 那是单删（五按钮）才需要的语义。
    const nextSelection = {
      ...selection,
      lineIds: [],
      activeLineId: null,
      anchorLineId: null,
      wordIndices: [],
    }

    set({ log: next, replay: nextReplay, selection: nextSelection })
  },

  appendBlankLine: (text = '', afterLineId) => {
    const { document, log, replay } = get()
    // 时间戳与行一起写进基线：新建行不进日志，所以不能事后用 stampLine 补
    const timeMs = afterLineId === undefined ? null : inferInitialTimeMs(document, replay, afterLineId)
    const newLine = createLyricLine(text, { timeMs })
    let lines: LyricLine[]
    if (afterLineId === undefined) {
      lines = [...document.lines, newLine]
    } else {
      const index = document.lines.findIndex((line) => line.id === afterLineId)
      lines =
        index < 0
          ? [...document.lines, newLine]
          : [...document.lines.slice(0, index + 1), newLine, ...document.lines.slice(index + 1)]
    }
    // 不进日志：新行直接落进文档，因此它永远属于回放基线
    const nextDocument: LyricDocument = { ...document, lines, updatedAt: Date.now() }
    set({ document: nextDocument, replay: computeReplay(nextDocument, log) })
    return newLine.id
  },

  undoLastAction: () => {
    const { log, document, selection } = get()
    // 与 core `undoLast` 同口径：只认「生效中且可撤销」的记录。
    // 没有目标时不写 state，把「是否撤销成功」交给调用方决定要不要提示。
    const hasTarget = log.entries.some((entry) => entry.status === 'active' && isRevertable(entry.kind))
    if (!hasTarget) return false
    const next = undoLast(log)
    const nextReplay = computeReplay(document, next)
    // 与撤销前逐条对比，收集本次由 active 翻成 undone 的条目，供重做使用
    const redoEntryIds = next.entries
      .filter((entry) => {
        if (entry.status !== 'undone') return false
        const before = log.entries.find((item) => item.id === entry.id)
        return before !== undefined && before.status === 'active'
      })
      .map((entry) => entry.id)
    set({
      log: next,
      replay: nextReplay,
      selection: reconcileSelectionAfterUndo(document, nextReplay, selection),
      redoEntryIds,
    })
    return true
  },

  redoLastAction: () => {
    const { log, document, selection, redoEntryIds } = get()
    if (redoEntryIds.length === 0) return false
    // 防御：目标必须仍全部处于 undone；只要有一个失效就整体作废，避免串批次
    const allUndone = redoEntryIds.every((entryId) => {
      const entry = getEntry(log, entryId)
      return entry !== null && entry.status === 'undone'
    })
    if (!allUndone) {
      set({ redoEntryIds: [] })
      return false
    }
    const next = restoreEntries(log, redoEntryIds)
    const nextReplay = computeReplay(document, next)
    set({
      log: next,
      replay: nextReplay,
      selection: reconcileSelectionAfterUndo(document, nextReplay, selection),
      redoEntryIds: [],
    })
    return true
  },

  undoByKindAction: (kind) => {
    const { log, document, selection } = get()
    const next = undoByKind(log, kind)
    const nextReplay = computeReplay(document, next)
    set({
      log: next,
      replay: nextReplay,
      selection: reconcileSelectionAfterUndo(document, nextReplay, selection),
      // 绕开 undoLastAction 改历史：旧的重做批次不再可信
      redoEntryIds: [],
    })
  },

  undoSelectedEntries: () => {
    const { log, document, selection } = get()
    // 仅记录类（如导入）没有可回退的目标，先剔除；一个都不剩时明确提示，
    // 而不是静默无效（日志面板的勾选框本轮仍可见）
    const targets = selection.entryIds.filter((entryId) => {
      const entry = getEntry(log, entryId)
      return entry !== null && entry.status === 'active' && isRevertable(entry.kind)
    })
    if (targets.length === 0) {
      set({ notice: '所选记录中无可撤销项', selection: { ...get().selection, entryIds: [] } })
      return
    }
    const next = undoEntries(log, targets)
    const nextReplay = computeReplay(document, next)
    set({
      log: next,
      replay: nextReplay,
      selection: reconcileSelectionAfterUndo(document, nextReplay, selection),
      // 绕开 undoLastAction 改历史：旧的重做批次不再可信
      redoEntryIds: [],
    })
  },

  restoreSelectedEntries: () => {
    const { log, document, selection } = get()
    const next = restoreEntries(log, selection.entryIds)
    const nextReplay = computeReplay(document, next)
    set({
      log: next,
      replay: nextReplay,
      selection: reconcileSelectionAfterUndo(document, nextReplay, selection),
      // 手动恢复同样绕开重做栈：旧批次作废
      redoEntryIds: [],
    })
  },

  toggleEntrySelection: (entryId) => {
    const { entryIds } = get().selection
    const next = entryIds.includes(entryId)
      ? entryIds.filter((id) => id !== entryId)
      : [...entryIds, entryId]
    set({ selection: { ...get().selection, entryIds: next } })
  },

  clearEntrySelection: () => set({ selection: { ...get().selection, entryIds: [] } }),

  selectEntries: (ids) => {
    // 去重但保持传入顺序（全选按列表顺序传入，计数与后续撤销都依赖这个顺序稳定）
    set({ selection: { ...get().selection, entryIds: Array.from(new Set(ids)) } })
  },

  toggleEntryExpanded: (entryId) => {
    const { expandedEntryIds } = get().logView
    const next = expandedEntryIds.includes(entryId)
      ? expandedEntryIds.filter((id) => id !== entryId)
      : [...expandedEntryIds, entryId]
    set({ logView: { ...get().logView, expandedEntryIds: next } })
  },

  openArchivedEntry: (entryId) => {
    const { logView } = get()
    set({
      logView: {
        ...logView,
        tab: 'archived',
        // 清掉筛选，保证跳过去的这条一定可见
        filter: {},
        expandedEntryIds: logView.expandedEntryIds.includes(entryId)
          ? logView.expandedEntryIds
          : [...logView.expandedEntryIds, entryId],
        focusEntryId: entryId,
      },
      selection: { ...get().selection, entryIds: [] },
    })
  },

  setLogTab: (tab) =>
    set({
      logView: { ...get().logView, tab, focusEntryId: null },
      // 选择是页签内的概念，切页签时清空，避免"撤销 / 恢复"用错上下文
      selection: { ...get().selection, entryIds: [] },
    }),

  setArchivedDisplay: (mode) => set({ logView: { ...get().logView, archivedDisplay: mode } }),

  patchLogFilter: (patch) => set({ logView: { ...get().logView, filter: { ...get().logView.filter, ...patch } } }),

  resetLogFilter: () => set({ logView: { ...get().logView, filter: {} } }),

  selectLine: (lineId) =>
    // 普通点击即「非 Shift 点击」：anchor 跟随被点行（`null` 时一并清空）；
    // 字级游标由行级派生（有字级落首字，无字级清空）
    set(commitLineSelection(get(), lineId ? [lineId] : [], lineId, lineId)),

  selectWordAt: (lineId, wordIndex) => {
    const current = get()
    // 只接受可见行：避免把不存在的 id 写进选区
    const line = visibleLineOf(current.document, current.replay, lineId)
    if (line === undefined) return
    const inSelection = current.selection.lineIds.includes(lineId)
    // 多选时保留选区与锚点，只把活动行挪过去；未选中则等价单选
    const lineIds = inSelection ? current.selection.lineIds : [lineId]
    const anchorLineId = inSelection ? current.selection.anchorLineId : lineId
    set(commitLineSelection(current, lineIds, lineId, anchorLineId, wordIndex))
  },

  setCursorOnly: (lineId) =>
    set({
      selection: {
        ...get().selection,
        // Tab 只挪光标：清空行选区（entryIds 是日志条目多选，不在本次语义内，原样保留）
        lineIds: [],
        activeLineId: lineId,
        anchorLineId: lineId,
        // Esc / Tab 退出字卡多选，但保留单字游标（既有语义）
        wordIndices: [],
      },
    }),

  setActiveLine: (lineId) =>
    set({
      selection: {
        ...get().selection,
        // 只挪光标：lineIds / entryIds 原样保留；锚点跟到新行（对齐 Ctrl+点击口径）
        activeLineId: lineId,
        anchorLineId: lineId,
        // 活动行换了，旧行的字卡多选集合不再有归属
        wordIndices: [],
      },
    }),

  toggleActiveLineSelection: () => {
    const { selection } = get()
    const activeLineId = selection.activeLineId
    // 无光标：没有可切换的目标行，直接返回
    if (activeLineId === null) return
    const inSelection = selection.lineIds.includes(activeLineId)
    set({
      selection: {
        ...selection,
        // 加 / 减都停在光标行；减到空即 `lineIds` 归 []
        lineIds: inSelection
          ? selection.lineIds.filter((id) => id !== activeLineId)
          : [...selection.lineIds, activeLineId],
        activeLineId,
        anchorLineId: activeLineId,
        // 行级加 / 减选重设归属，字卡多选一并退出
        wordIndices: [],
      },
    })
  },

  toggleLineSelection: (lineId) => {
    const { document, replay, selection } = get()
    // 零.1：无类型判定 —— 异类行照常 toggle，不再忽略。
    // 只保留"存在性"过滤：目标不可见（不存在）时忽略。
    const target = deriveVisibleLines(document, replay).find((line) => line.id === lineId)
    if (target === undefined) return
    if (selection.lineIds.includes(lineId)) {
      const remaining = selection.lineIds.filter((id) => id !== lineId)
      if (remaining.length === 0) {
        // 减空最后一个成员：合法「无选中」，anchor 与字级游标一并清空
        set(commitLineSelection(get(), [], null, null))
        return
      }
      set(
        commitLineSelection(
          get(),
          remaining,
          // 被减的恰是当前激活行 → 落到剩余成员最后一项；否则激活行原样保留
          selection.activeLineId === lineId
            ? remaining[remaining.length - 1]
            : selection.activeLineId,
          // 二.2 字面：Ctrl 点击一律重设锚点为被点行，无论加选还是减选
          lineId,
        ),
      )
      return
    }
    // 加选：激活行与锚点都跟随被点行
    set(commitLineSelection(get(), [...selection.lineIds, lineId], lineId, lineId))
  },

  selectLineRange: (lineId) => {
    const { document, replay, selection } = get()
    const visible = deriveVisibleLines(document, replay)
    const targetIndex = visible.findIndex((line) => line.id === lineId)
    const anchorIndex =
      selection.anchorLineId === null
        ? -1
        : visible.findIndex((line) => line.id === selection.anchorLineId)
    // 锚点缺失 / 不可见、或目标行不可见 → 退化为普通点击
    if (anchorIndex < 0 || targetIndex < 0) {
      get().selectLine(lineId)
      return
    }
    const start = Math.min(anchorIndex, targetIndex)
    const end = Math.max(anchorIndex, targetIndex)
    // 零.2：范围全纳入，不再按类型过滤；锚点在范围内，故成员必非空
    const memberIds = visible.slice(start, end + 1).map((line) => line.id)
    // 目标必在范围内 → 它就是激活行（零.3：锚点只作范围起点，不再决定集合类型）；
    // Shift+点击不改锚点；字级游标由行级重新派生，不留在旧行
    set(commitLineSelection(get(), memberIds, lineId, selection.anchorLineId))
  },

  clearLineSelection: () => set(commitLineSelection(get(), [], null, null)),

  setLineSelection: (lineIds, activeLineId, anchorLineId) => {
    const { document, replay } = get()
    const visibleIds = new Set(
      selectVisibleLines(document, replay).map((line) => line.id),
    )
    // 去重 + 过滤不可见 + 保序
    const nextLineIds = [...new Set(lineIds)].filter((id) => visibleIds.has(id))
    if (nextLineIds.length === 0) {
      set(commitLineSelection(get(), [], null, null))
      return
    }
    // 硬不变量：lineIds 非空 ⇒ activeLineId 非空；active 可见（即使不在 lineIds 内）则保留
    const nextActive =
      activeLineId !== null && visibleIds.has(activeLineId) ? activeLineId : nextLineIds[0]
    const nextAnchor =
      anchorLineId !== null && visibleIds.has(anchorLineId) ? anchorLineId : nextActive
    set(commitLineSelection(get(), nextLineIds, nextActive, nextAnchor))
  },

  setWordCursor: (lineId, wordIndex = 0) => {
    // 跨行护栏：游标只允许落在活动行。字卡旧接线若还有漏网，会在这里被纠正成完整选区变更，
    // 而不是留下「游标指向非活动行」这种会被 selectWordCursor 静默过滤掉的非法态。
    // activeLineId 为 null 时保留「有游标无选区」合法退化态（resolveActiveLine 会自愈补选区）。
    const activeLineId = get().selection.activeLineId
    if (lineId !== null && activeLineId !== null && lineId !== activeLineId) {
      get().selectWordAt(lineId, wordIndex)
      return
    }
    // lineId 为 null = 清空游标；wordIndex 必须是非负整数，否则退化为首字
    const index = Number.isInteger(wordIndex) && wordIndex >= 0 ? wordIndex : 0
    set({
      // 游标与多选集合同源：单字游标 ⇒ 集合恰为 [index]
      selection: {
        ...get().selection,
        wordIndices: lineId === null ? [] : [index],
      },
      wordCursor: lineId === null ? null : { lineId, wordIndex: index },
    })
  },

  setPlayhead: (timeMs) =>
    set({ playback: { ...get().playback, playheadMs: Math.max(0, Math.round(timeMs)) } }),

  setPlaying: (isPlaying) => set({ playback: { ...get().playback, isPlaying } }),

  setRate: (rate) => set({ playback: { ...get().playback, rate } }),

  setVolume: (volume) =>
    set({ playback: { ...get().playback, volume: Math.min(1, Math.max(0, volume)) } }),
}))

