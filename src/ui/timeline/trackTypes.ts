import type { LyricLine } from '@core'
import type { MajorChangeLine } from '../components/MajorChangeDialog'
import type { BlockCardMode, WordChipBox } from './blockLayout'
import type { DisplayChip } from './displayChips'
import type { SelectModifiers } from './LyricBlock'

export interface RowModel {
  line: LyricLine
  /** 行级时间戳（回放后） */
  times: number[]
  /** 字级时间戳（回放后），缺项为 `null` */
  wordTimes: Array<number | null>
  /** 字级 chip（同时间合并后的显示单元，供放大态使用） */
  chips: DisplayChip[]
  /** 块起点（毫秒） */
  startMs: number
  /** 块时长（毫秒） */
  spanMs: number
  /** 是否未打轴 */
  isUntimed: boolean
}

/** 布局结果：在 {@link RowModel} 之上补出行号与像素区间。 */
export interface LaidOutRow {
  row: RowModel
  /** 落在第几行（0 / 1） */
  rowIndex: number
  /** 块左边缘（像素，轨道坐标） */
  startPx: number
  /** 块宽（像素） */
  widthPx: number
  /** 块右边缘（像素，轨道坐标） */
  endPx: number
  /** 是否与同排前一块有像素交叠（几何真值，非 `layoutBlock.overlapsNext`） */
  overlapsPrev: boolean
  /** 卡片形态（放大态为 `word`） */
  mode: BlockCardMode
  /** 字级 chip 的块内绝对坐标（仅 `word` 模式有值） */
  wordChips: WordChipBox[] | null
  /** 是否降级为极窄的菱形关键帧 */
  isDegraded: boolean
}

/** 一次按下会落入的五种分派模式。 */
export type DragMode =
  /** 带修饰键的点击：不拖动，松手时按点选语义派发（Ctrl / Shift 由上层分派） */
  | 'click'
  /** 多选但被按块未打轴：不允许拖动，只记「已拖动」以便松手时区分点击 */
  | 'blocked'
  /** 单块拖动：已打轴走平移，未打轴走打轴 */
  | 'single'
  /** 多选拖动：参与集（≥2 行）一起平移 */
  | 'multi'
  /** 字级拖动：只平移被按字卡（必要时由数据层联动行头） */
  | 'word'
  /** 行首拖动（推土机）：拖动中只改行首，松手推平被越过的字卡 */
  | 'line-start'

/** 一次按下的过程状态。整个过程不触发渲染，故放在 ref 里。 */
export interface DragSession {
  pointerId: number
  /** 被按下的行 ID */
  pressedLineId: string
  /** 按下时的指针横坐标 */
  startClientX: number
  /** 分派模式 */
  mode: DragMode
  /** 是否已越过 {@link DRAG_THRESHOLD_PX} */
  dragging: boolean
  /** 按下时捕获的修饰键（`click` 模式派发用） */
  modifiers: SelectModifiers
  /** 吸附基准起点（被按块的起点毫秒） */
  pressedStartMs: number
  /**
   * 本次拖动涉及的最早时间（多选取各行首个时间的最小值；无时间的行忽略）。
   * `Number.POSITIVE_INFINITY` 表示无时间约束（未打轴整块 / 纯点击）。
   */
  minStartMs: number
  /** 被按块是否未打轴（`single` 模式决定落 stampLine 还是 offset） */
  pressedIsUntimed: boolean
  /** 本次要一起位移的行（`multi` 为参与集，`single` 为单块） */
  moveLineIds: string[]
  /** 吸附时排除的时间值（参与集自身的全部时间戳，避免"拖到自己上"恒命中） */
  excludeTimesMs: number[]
  /** 参与集在渲染窗口内的块节点（窗口外的成员不渲染，提交后由回放结果补齐） */
  nodes: Map<string, HTMLElement>
  /** not-allowed 提示元素（`blocked` 模式） */
  blockedEl: HTMLElement | null
  /** 本会话是否已挂起跟随（按块即挂起，松手 / 取消时按设置恢复） */
  followSuspended: boolean
  /** 字级拖动：所属行 ID（`word` 模式） */
  wordLineId?: string
  /** 字级拖动：被拖字卡覆盖的字下标（`word` 模式） */
  wordIndices?: number[]
  /** 字级拖动：被按下的字卡节点，位移直接写它的 inline style（`word` 模式） */
  wordChipEl?: HTMLElement
  /** 行首拖动：按下时的块宽（像素），拖动中宽度 = 该值 - dx */
  pressedWidthPx?: number
  /** 行首拖动：块根原 inline 几何（命令式改写前捕获，撤销时原样还原） */
  lineStartOrigin?: { left: string; width: string }
  /** 行首拖动：内层 word 容器，反向 transform 让字卡在屏上不动 */
  lineStartInner?: HTMLElement | null
}

/** 待确认的一次「重大改变」（多选拖动）：块保留临时位移停在吸附落点，等用户裁决。 */
export interface PendingMajorChange {
  /** 本次拖动会话（确认 / 取消都还要用它的 nodes 与 moveLineIds） */
  session: DragSession
  /** 本次位移量（毫秒） */
  deltaMs: number
  /** 受影响行（行号 + 文本），供确认框展示 */
  lines: MajorChangeLine[]
}
