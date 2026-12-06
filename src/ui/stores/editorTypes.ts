import type {
  AudioAsset, LyricDocument, OperationKind, OperationLog,
  OperationLogFilter, ReplayState, ValidationIssue, WordSegment,
} from '@core'
import type { AppSettings } from './settingsStore'

/** 日志面板的页签。 */
export type LogTab =
  /** 总：全部修改记录按操作顺序排列 */
  | 'all'
  /** 修改：只看生效中的修改记录 */
  | 'edits'
  /** 报错：只看校验问题 */
  | 'issues'
  /** 已归档：装被撤销的原始修改记录本身，可恢复 */
  | 'archived'
  /** 忽略：装被忽略的报错 */
  | 'ignored'

/** 播放控制状态。音频尚未接入，第一阶段只维护界面状态。 */
export interface PlaybackState {
  /** 是否正在播放 */
  isPlaying: boolean
  /** 播放头位置（毫秒） */
  playheadMs: number
  /** 播放速率 */
  rate: number
  /** 音量，`[0, 1]` */
  volume: number
}

/** 选择状态。 */
export interface SelectionState {
  /** 选中的行 ID */
  lineIds: string[]
  /** 当前激活行 ID（光标所在行） */
  activeLineId: string | null
  /**
   * 范围选择的锚点行 ID。
   *
   * 取值 =「上一次非 Shift 点击的行」（Ctrl 点击也重设）；Shift+点击不改锚点。
   * 锚点为 `null` 或不在可见行时，Shift+点击退化为普通点击。
   * 无选中状态下同样为 `null`。
   */
  anchorLineId: string | null
  /** 选中的日志记录 ID，用于批量撤销 / 恢复所选 */
  entryIds: string[]
  /**
   * 同一行内多选的字下标集合（升序、去重）。
   *
   * **空数组 = 非多选态**（单字游标仍可在 `wordCursor` 里保留）；
   * 非空时必须是 `wordCursor.lineId` 这一行的下标，且包含 `wordCursor.wordIndex`。
   * `lineIds` 为空时必为空 —— 多选字卡永远从属于一个已选中的活动行。
   */
  wordIndices: readonly number[]
}

/** 已撤销记录在"总"页签中的显示模式。 */
export type ArchivedDisplay = 'thin' | 'hidden' | 'normal'

/** 日志面板视图状态。 */
export interface LogViewState {
  /** 当前页签 */
  tab: LogTab
  /** 筛选条件 */
  filter: OperationLogFilter
  /** 总页签中已撤销记录的显示模式 */
  archivedDisplay: ArchivedDisplay
  /** 处于展开状态的记录 ID；展开后才显示影响范围、变化量与状态历史 */
  expandedEntryIds: string[]
  /** 刚从"总"页签细行跳过来的记录 ID，用于滚动定位并高亮，处理完即清空 */
  focusEntryId: string | null
}

/**
 * 行文本的局部改动。
 *
 * 未提供的字段保持原值；显式给 `null` 表示清空该字段。
 */
export interface LineTextPatch {
  text?: string
  translation?: string | null
  romanization?: string | null
  comment?: string | null
}

/** 编辑器整体状态与动作。 */
export interface EditorState {
  /** 当前文档 */
  document: LyricDocument
  /** 操作日志 */
  log: OperationLog
  /** 日志回放结果 */
  replay: ReplayState
  /** 校验问题列表（校验层尚未实现，第一阶段为空） */
  issues: ValidationIssue[]
  /** 当前音频资源，未加载音频为 `null` */
  audioAsset: AudioAsset | null
  /** 播放状态 */
  playback: PlaybackState
  /** 选择状态 */
  selection: SelectionState
  /**
   * 字级游标（文本流游标）：当前要打轴 / 已被高亮的字。
   *
   * **独立于 `selection` 存放**：行选择在换行时会被 `selectLine` 整体重写，
   * 若把游标塞进 `selection`，每次换行都会残留上一行的字下标。
   * `wordIndex` 是行模型 `wordTimestamps` 的**文本顺序**下标（与 chip 的时间顺序不同）。
   * 为 `null` 表示当前按行打轴（没有字级目标）。
   */
  wordCursor: { lineId: string; wordIndex: number } | null
  /** 日志面板视图 */
  logView: LogViewState
  /**
   * 最近一次「撤销最后一条」翻成 undone 的条目 id（仅保留最近一批）。
   *
   * 只由 {@link undoLastAction} 写入；绕开它改历史的入口（按种类撤销 / 批量撤销 /
   * 批量恢复 / 导入 / 会话恢复）一律清空，避免重做出串批次的陈旧记录。
   * 不持久化：刷新后重做栈自然清空。
   */
  redoEntryIds: string[]
  /**
   * 一次性提示文案（如「所选记录中无可撤销项」）。
   *
   * 存放于状态而非组件里，是因为触发它的动作（批量撤销）由日志面板发起，
   * 而提示浮层在根组件渲染；展示后由 UI 调用 {@link clearNotice} 清空。
   */
  notice: string | null
  /** 清空一次性提示 */
  clearNotice: () => void

  /**
   * 导入一份解析好的文档，替换当前会话。
   *
   * 文档、日志、回放是同一份会话的三面，必须整体重建：
   * 新文档配一份新日志，并追加一条 `import` 记录作为这段编辑史的起点。
   * 音频是独立维度，导入歌词**不影响**已加载的音频与播放状态，
   * 只把音频引用接到新文档上，并默认选中第一可见行。
   *
   * @param document 解析得到的文档
   * @param sourceName 源文件名，用于日志描述
   * @param issues 解析阶段发现的异常（正常为空）
   */
  importDocument: (document: LyricDocument, sourceName: string, issues?: ValidationIssue[]) => void
  /**
   * 记录已加载的音频资源，并把它挂到 `document.audioRef`。
   *
   * 加载时追加一条 `import` 记录留痕（不可撤销）；传 `null` 表示卸载，不写日志。
   *
   * @param asset 音频资源；传 `null` 表示卸载
   */
  attachAudio: (asset: AudioAsset | null) => void
  /**
   * 用本地会话整体替换当前状态（启动恢复专用）。
   *
   * 与 {@link importDocument} 的区别：不解析、不追加日志、不选中任何行，
   * 只是把持久化的四份数据原样装回去；回放按恢复的文档 + 日志重算。
   *
   * @param input 会话快照
   */
  hydrateFromSession: (input: {
    document: LyricDocument
    log: OperationLog
    settings: AppSettings
    audioAsset: AudioAsset | null
  }) => void

  /**
   * 拖动**已打轴**的行：整行平移 `deltaMs`。
   *
   * 变化量用 `offset`，`scope` 里同时带上该行的全部字级下标 ——
   * 回放时行级与字级被施加同一个偏移，字级时间戳因此保持相对间距一起走。
   *
   * @param lineId 目标行 ID
   * @param deltaMs 位移（毫秒），正数延后、负数提前
   */
  nudgeLine: (lineId: string, deltaMs: number) => void
  /**
   * 拖动**未打轴**的行：把它打轴到绝对时间 `timeMs`。
   *
   * 变化量用 `absolute`，未打轴行在基线里没有时间戳，
   * 回放对空基线同样生效（`?? []` 兜底后写入首个行级时间戳）。
   *
   * @param lineId 目标行 ID
   * @param timeMs 落点时间（毫秒）
   */
  stampLine: (lineId: string, timeMs: number) => void
  /**
   * 虚拟块落定：把未打轴行的虚拟起点 + 拖动位移写成真实行级时间。
   *
   * 与 {@link stampLine} 的差别只有一处：该行若有**未打轴的字级**，
   * 按 `landedMs + i × WORD_CUT_DEFAULT_GAP_MS` 一并补成真实字级时间，
   * 让虚拟卡拖动落地后与真实卡形态一致。整笔打包进同一条 `absolute`，
   * 一次撤销即可全部回到未打轴。
   *
   * @param lineId 目标行 ID
   * @param startMs 落定后的行级时间（毫秒）
   */
  placeVirtualLineTime: (lineId: string, startMs: number) => void
  /**
   * 行首拖动（推土机）：把行首移到 `newStartMs`，并推平被越过的字卡。
   *
   * 行级时间是本行的绝对锚点，行首右移后，凡是时间早于新行首的字卡都会
   * 落到块左缘之外；这里把它们一并推到新行首（时间等于行级）。
   * 行级项与被推平的每个字级项打包进**同一条** `absolute`，
   * 松手后一步撤销即可全部复原。
   *
   * 没有被越过的字卡时等价于 {@link stampLine}。
   *
   * @param lineId 目标行 ID
   * @param newStartMs 新行首时间（毫秒）
   */
  setLineStartWithPush: (lineId: string, newStartMs: number) => void

  /**
   * 把**一组已打轴的行**整体平移 `deltaMs`（多选拖动 / 多选方向键微调共用）。
   *
   * 三态分流，口径唯一：
   * - 参与集为空（成员全被删 / 全未打轴）：静默返回，不写日志；
   * - 只剩 1 行：转 {@link nudgeLine}（落 `manual-nudge`），与单块拖动逐字段一致；
   * - 2 行及以上：写**一条** `selection-offset`（`offset` 模式，`scope.lineIds` 覆盖整组、
   *   `wordRefs` 带全部字级），回放时整组同加同一偏移。
   *
   * 参与集 = `lineIds` ∩ 可见行 ∩ 已打轴，按可见行顺序输出 —— 拖动与方向键微调共用，
   * 不存在"一处含未打轴行、一处不含"的分叉。
   *
   * @param lineIds 目标行 ID 集合（可含不可见 / 未打轴行，会被过滤掉）
   * @param deltaMs 位移（毫秒），正数延后、负数提前
   */
  moveLinesByOffset: (lineIds: string[], deltaMs: number) => void

  /**
   * 上移 / 下移：交换两行的**文本**。
   *
   * 交换 `text` / `translation` / `romanization` / `comment`；
   * 行级时间戳留在原位（时间轴上两个块的位置不动，只有文字换），
   * 两行的字级时间戳一并清空 —— 文本换了，原字级已无意义。
   * 本条记录可撤销，撤销后重放会从基线复原字级。
   *
   * @param lineIdA 第一行 ID
   * @param lineIdB 第二行 ID
   */
  swapLineText: (lineIdA: string, lineIdB: string) => void
  /**
   * 行编辑改文本（含翻译、罗马音、注释），可撤销。
   *
   * **清空字级只在正文真的变化时发生**：`text` 变了，原有字级时间戳的
   * `range` 全部失效，必须连带清空；只改翻译 / 罗马音 / 注释时字级仍然有效，
   * 一并清空是错误行为，因此由本实现内部比较新旧正文决定，不由调用方指定。
   *
   * @param lineId 目标行 ID
   * @param patch 局部改动；未提供的字段保持原值
   */
  editLineText: (lineId: string, patch: LineTextPatch) => void
  /**
   * 批量改写一行的字级时间戳（行编辑弹窗的"字级微调"），可撤销。
   *
   * 一次保存只写**一条** `word-timestamp` 记录、`values` 带多项：
   * `absolute` 模式本就是批量设计，整批一起撤销才符合"我刚在弹窗里改的那批"的直觉。
   *
   * 只覆盖 `timeMs`；字级的文本与 `range` 来自行模型，不由日志改写。
   *
   * 输入框单向联动：若本次提交含首字（`wordIndex === 0`）且其时间早于当前行级时间，
   * 则在**同一条记录**里把行级时间强制拉齐到该首字时间（不弹确认框，直接生效）。
   * 拖拽触发的拉齐走 {@link nudgeWordsByOffset}，不经过这里。
   *
   * @param lineId 目标行 ID
   * @param values 逐项改动，`wordIndex` 是行模型 `wordTimestamps` 的数组下标
   * @returns 触发行级拉齐时返回新的行级时间（毫秒），否则 `null`
   */
  setWordTimestamps: (
    lineId: string,
    values: Array<{ wordIndex: number; timeMs: number; wordText?: string }>,
  ) => number | null
  /**
   * 按位移平移若干字级时间戳（字级拖拽），可撤销；**行级默认不动**。
   *
   * 单向联动规则（只允许字拉行，不允许行拉字）：
   * - **普通平移**：落 `offset`，只改 `wordRefs` 里的字级，`lineIds` 留空，
   *   因此行级与其余字级保持原位；
   * - **首字越界前移**：若首字在本次位移后早于行级时间，则落 `absolute`，
   *   把行级与首字一起拉到同一个目标时间（首字不会跑到行卡片之前）。
   *
   * 未打轴（回放无时间）的字不参与；`deltaMs` 为 0 或无有效字时 no-op。
   *
   * @param lineId 目标行 ID
   * @param wordIndices 目标字下标（行模型 `wordTimestamps` 的数组下标）
   * @param deltaMs 位移（毫秒），正数延后、负数提前
   */
  nudgeWordsByOffset: (lineId: string, wordIndices: number[], deltaMs: number) => void
  /**
   * 把一行的**行级时间戳**改到绝对时间 `timeMs`（行编辑弹窗的"行级时间戳"框），可撤销。
   *
   * 两种表达：
   * - **未打轴**（回放无行级时间）→ 落 `absolute`（与 {@link stampLine} 同口径）；
   * - **已打轴** → 落 `offset`，`offsetMs = 新值 − 当前回放值`，并把该行**全部字级**
   *   放进 `scope.wordRefs`，使字级随行级同加偏移、保持相对间距。
   *
   * 新值与当前回放值相等则 no-op，不写日志。
   *
   * 注：行级 `offset` 作用于该行**全部**行级时间戳，多时间戳行只改首个会连动其余。
   *
   * @param lineId 目标行 ID
   * @param timeMs 新的行级时间（毫秒）
   */
  setLineTime: (lineId: string, timeMs: number) => void
  /**
   * 清空一行的**行级时间戳与全部字级时间戳**，但**保留字级切分**，可撤销。
   *
   * 落一条 `manual-timestamp`（`delta.mode = 'clear-timestamps'`）：行本身留下，
   * 字级的 `text` / `range` 保留（仍可细分），只是时间不可用、展示为「未打轴」。
   *
   * 该行本就未打轴则 no-op。
   *
   * @param lineId 目标行 ID
   */
  clearLineTime: (lineId: string) => void
  /**
   * 提交一行的字块切分（写入新切分 + 初始字级时间，必要时补行级时间），可撤销。
   *
   * 锚点三层回退：行级时间 → 首字时间 → 调用方传入的时间轴占位起点。
   * 首块 = 锚点，后续每块顺延 `WORD_CUT_DEFAULT_GAP_MS`，越界下一行不封顶。
   *
   * 只写**一条** `word-segments` 记录，直接写绝对值（不走 `setLineTime` 的 offset
   * 平移逻辑，也不走 `setWordTimestamps` 的首字拉齐），撤销一次全退。
   * 对同一行再次提交 = 新记录整体覆盖旧切分与旧字级时间。
   *
   * 三层锚点全空时 no-op，不写日志。
   *
   * @param lineId 目标行 ID
   * @param segments 切分块（UTF-16 偏移，首尾相接、全覆盖）
   * @param opts `placementStartMs`：时间轴占位起点，前两层锚点都为空时使用；
   *   `times`：调用方指定每块时间，长度须与 `segments` 一致且均为非负有限数，
   *   传入时替代默认的锚点 + 200ms 序列
   * @returns `ok=false` 时 `reason` 区分「无锚点」「行不存在」「时间非法」
   */
  commitWordSegments: (
    lineId: string,
    segments: WordSegment[],
    opts?: { placementStartMs?: number; times?: number[] },
  ) => { ok: boolean; reason?: 'no-anchor' | 'line-not-found' | 'invalid-times' }
  /**
   * 删除一行歌词，可撤销。
   *
   * 删除作用于**文档基线里的行**；撤销后行回到列表，时间轴长度随之复原。
   *
   * @param lineId 目标行 ID
   */
  removeLine: (lineId: string) => void
  /**
   * 删除一批歌词行（多选删除），可撤销。
   *
   * 两态：
   * - **0（空集）**：去重 ∩ **可见行**后为空 → 静默返回（不写日志、不动选区）。
   *   这里的"可见"过滤是**刻意**的：一条 `remove-line` 的 `scope.lineIds` 若含
   *   无效行（已删 / 不存在），日志就带了无目标的引用。注意其判据与单行
   *   `removeLine` 的 `effectiveLineText` 守卫**不同**，是刻意不统一：
   *   `effectiveLineText` 认基线/覆盖层里的行，`可见` 还要剔除 `removedLineIds`。
   * - **≥1（单行或多行）**：写**一条** `remove-line`（`scope.lineIds` 为全部目标行），
   *   回放循环删除，故一次撤销整组复原。
   *
   * 落点固定为「直接无选中」：删除的是整个选区，删完选区必为空，故一次性落
   * `{ lineIds: [], activeLineId: null, anchorLineId: null }`（三字段全清），与点背景
   * 清空的"无选中"定义一致。多选删除**不模仿** `removeLine` 的"挑最近剩余"收口 ——
   * 那是单删（五按钮）才需要的语义。
   *
   * @param lineIds 目标行 ID 集合（类型无关）
   */
  removeLines: (lineIds: string[]) => void
  /**
   * 新建一行空白歌词。
   *
   * 按产品决定，新建行**仅记录在文档里、不进日志**：直接写进 `document.lines`
   * 并重建回放基线，因此它永远属于基线，与"删除只作用于基线行"自洽。
   * 该动作不可撤销。
   *
   * 给了 `afterLineId` 时，新行的初始时间戳按**锚点行推算**（见
   * {@link inferInitialTimeMs}）；时间戳与行一起写进基线，所以不能改用
   * `stampLine` 补 —— 那会留下一条可撤销的日志记录，与"新建行不可撤销"矛盾。
   *
   * @param text 初始文本，缺省为空串
   * @param afterLineId 插到该行**之后**；缺省时追加到末尾（此时不推算时间戳，
   *   新行保持未打轴）。该 ID 不在文档里时（例如它刚被删掉）退化为追加到末尾
   * @returns 新行的 ID，供调用方选中并滚动到可见
   */
  appendBlankLine: (text?: string, afterLineId?: string) => string

  /**
   * 撤销最后一条可撤销记录。
   *
   * @returns 是否真的撤销了一条；无合法目标时返回 `false` 且不写任何 state，
   *   供 UI 决定是否提示「没有可撤销的记录」
   */
  undoLastAction: () => boolean
  /**
   * 恢复最近一次撤销的条目（重做）。
   *
   * @returns 是否真的恢复；`redoEntryIds` 为空、或其中任一 id 已不在日志 /
   *   已不是 `undone` 时清空重做栈并返回 `false`（不写日志）
   */
  redoLastAction: () => boolean
  /** 按类型撤销（分级回退） */
  undoByKindAction: (kind: OperationKind) => void
  /** 批量撤销选中的记录 */
  undoSelectedEntries: () => void
  /** 恢复所选（把已撤销的记录重新生效） */
  restoreSelectedEntries: () => void
  /** 切换一条日志记录的选中态 */
  toggleEntrySelection: (entryId: string) => void
  /** 批量选中（供全选使用）；只改 `entryIds`，不切页签、不清筛选 */
  selectEntries: (ids: string[]) => void
  /** 清空日志选择 */
  clearEntrySelection: () => void
  /** 折叠 / 展开一条记录的详情 */
  toggleEntryExpanded: (entryId: string) => void
  /** 从"总"页签细行跳到"已归档"页签，并展开该条记录 */
  openArchivedEntry: (entryId: string) => void
  /** 切换日志页签 */
  setLogTab: (tab: LogTab) => void
  /** 设置"总"页签中已撤销记录的显示模式 */
  setArchivedDisplay: (mode: ArchivedDisplay) => void
  /** 合并式更新筛选条件 */
  patchLogFilter: (patch: Partial<OperationLogFilter>) => void
  /** 重置筛选条件 */
  resetLogFilter: () => void
  /** 选择行 */
  selectLine: (lineId: string | null) => void
  /**
   * Tab 导航专用：**清空选区、只留光标**。把 `activeLineId` 设为 `lineId`，
   * 同时把 `lineIds` 清空（`[]`）。
   *
   * 与 {@link selectLine} 的区别：`selectLine` 把选区替换为「新行单选」，
   * 本 action 则把选区清空 —— Tab 只负责挪光标，不留任何选中。
   *
   * `anchorLineId` 一并设为 `lineId`：选区已清空，锚点指向旧行无意义；
   * 且鼠标来源已被列表 `onFocus` 的 `:focus-visible` 守卫挡住，不会误改锚点、
   * 破坏 Shift 范围选。
   *
   * @param lineId 光标落点行 ID
   */
  setCursorOnly: (lineId: string) => void
  /**
   * 只挪光标、**保住选区**、重设锚点。
   *
   * 与 {@link setCursorOnly} 的唯一区别：本 action **不动 `lineIds`**
   * （`setCursorOnly` 会把选区清空）。`anchorLineId` 跟到新光标行，
   * 与鼠标 `Ctrl+点击`「一律重设锚点」的口径一致 —— 供 `Ctrl+↑/↓`
   * 「挪光标 + 保选区」使用。
   *
   * `entryIds`（日志条目多选）不在本次语义内，原样保留。
   *
   * @param lineId 光标落点行 ID
   */
  setActiveLine: (lineId: string) => void
  /**
   * 光标行开关（`Ctrl+Enter`）：把**当前光标行**加入 / 移出选区。
   *
   * - `activeLineId === null` → 无操作；
   * - 光标行已在 `lineIds` → 移出（**可为空**，`lineIds` 归 `[]`）；
   * - 否则 → 加入。
   *
   * 两种情况都**不动 `activeLineId`**（光标停在原行），`anchorLineId`
   * 跟到光标行。`entryIds` 原样保留。
   *
   * 与 {@link toggleLineSelection} 的区别：后者减选时会把 `activeLineId`
   * 跳到剩余成员末项 / 清空，本 action 恒停在光标行。
   */
  toggleActiveLineSelection: () => void
  /**
   * Ctrl(mac Cmd)+点击：切换一行的选中态。
   *
   * - 未选中 → 加入选中集，`activeLineId` 与锚点都跟随被点行；
   * - 已选中 → 移出选中集，锚点仍重设为被点行（与加选同口径）；
   *   被移出的恰是当前激活行时，`activeLineId` 落到剩余成员最后一项，
   *   剩余为空则整组清空（合法「无选中」）。
   *
   * @param lineId 被点击的行 ID
   */
  toggleLineSelection: (lineId: string) => void
  /**
   * Shift+点击：从锚点到目标行按可见行顺序范围选（含两端）。
   *
   * 锚点为 `null`、不在可见行，或目标行不可见时退化为普通点击
   * （因此「无选中状态下 Shift+点击 = 普通点击」）。锚点本身不改。
   *
   * @param lineId 被点击的行 ID
   */
  selectLineRange: (lineId: string) => void
  /** 清空行选择：`lineIds` / `activeLineId` / `anchorLineId` 一并归零（点时间轴背景时用） */
  clearLineSelection: () => void
  /**
   * 批量设置行选区（歌词列表行内多选框 / 表头全选用）。
   *
   * 只写选区三字段，不写日志、不移动视口。`lineIds` 会去重、过滤掉不可见行并保持传入顺序；
   * 传空数组等价于三字段全清。非空时 `activeLineId` 为空或不可见则回落到 `lineIds[0]`
   * （硬不变量「`lineIds` 非空 ⇒ `activeLineId` 非空」的最小例外处理）；
   * 可见则原样保留（允许 active 不在 lineIds 内）。`anchorLineId` 为空或不可见时跟随 active。
   *
   * @param lineIds 目标选中行 ID 列表
   * @param activeLineId 期望的激活行；`null` 表示交给回落规则
   * @param anchorLineId 期望的锚点行；`null` 表示跟随 active
   */
  setLineSelection: (lineIds: string[], activeLineId: string | null, anchorLineId: string | null) => void
  /**
   * 设置字级游标。
   *
   * `lineId` 传 `null` 表示**清空游标**（回到整行打轴模式）；
   * 此时 `wordIndex` 被忽略，内部一律落 `null`。
   *
   * 本 action 只写游标，**不动行选择**：换行由调用方（命令层 / 轨道）
   * 显式调 `selectLine` / `setActiveLine`，两件事分开才能保证视口与高亮各自可控。
   *
   * @param lineId 游标所在行 ID；`null` 表示清空
   * @param wordIndex 字在行模型 `wordTimestamps` 中的文本顺序下标（默认 0）
   */
  setWordCursor: (lineId: string | null, wordIndex?: number) => void
  /**
   * 选中某行的某个字：行选区与字级游标一次落定（字卡点击 / 拖动提交的唯一入口）。
   *
   * 内部走 commitLineSelection，因此游标一定落在 activeLineId 上：
   * - 该行已在选区：lineIds / anchorLineId 原样保留，只把 activeLineId 挪到该行；
   * - 该行不在选区：等价单选（lineIds=[lineId]，anchorLineId=lineId）；
   * - 行不可见：静默返回，不写半个状态；
   * - wordIndex 越界：由 commitLineSelection 夹到末字。
   */
  selectWordAt: (lineId: string, wordIndex: number) => void
  /**
   * 给某个字打轴（空格打轴的字级分支），可撤销。
   *
   * 落**一条** `word-timestamp`（`absolute`）：
   * - 字级项 `{ lineId, wordIndex, timeMs }`；
   * - 若 `wordIndex === 0` 且该行**尚无行级时间**，同一条 `values` 里再带一项
   *   `{ lineId, wordIndex: null, timeMs }` —— 未打轴行的块起点来自占位，
   *   不同时写行级会让字卡坐标错位；同条日志也保证撤销一步即回到打轴前。
   *
   * 写入后游标顺延一个字；已是本行最后一个字则清空游标，
   * 由命令层（`stampAtCursor`）决定是否换到下一可见行。
   *
   * @param lineId 目标行 ID
   * @param wordIndex 目标字的文本顺序下标
   * @param timeMs 落点时间（毫秒）
   */
  stampWordAt: (lineId: string, wordIndex: number, timeMs: number) => void
  /** 设置播放头位置 */
  setPlayhead: (timeMs: number) => void
  /**
   * 设置播放状态。
   *
   * 由音频端口的 `onStateChange` 驱动，而不是按钮自己翻转 ——
   * 音频时钟是播放的唯一基准（架构文档 §6.4），界面只是它的镜像。
   *
   * @param isPlaying 是否正在播放
   */
  setPlaying: (isPlaying: boolean) => void
  /** 设置播放速率 */
  setRate: (rate: number) => void
  /** 设置音量 */
  setVolume: (volume: number) => void
}
