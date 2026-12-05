import { WORD_CUT_DEFAULT_GAP_MS } from '../../core/lyrics/wordTimes'
import { DEFAULT_BLOCK_MS } from './constants'

/** 行级虚拟起点所需的输入：每行的回放后行级时间戳（未打轴为空数组）。 */
export interface VirtualLineStartInput {
  times: readonly number[]
}

/**
 * 为每一行解析「渲染用起点」：已打轴行取首个时间戳，未打轴行按占位间隔依次右移。
 *
 * 本函数是从 `LyricTrack` 的现有现算逻辑**原样搬出**的纯函数：
 * - 基准 = 所有已打轴行首个时间戳的最大值（没有则退化为 0）；
 * - 未打轴行起点 = 基准 + (未打轴序号 + (有已打轴行 ? 1 : 0)) × {@link DEFAULT_BLOCK_MS}；
 * - 已打轴行起点 = 首个时间戳。
 *
 * 注意：基准取的是「最大 start」而非「最大块尾」，块特别宽时虚拟块可能与前一前块
 * 视觉重叠。这是搬家前既有的口径，本轮不修（已知限制）。
 *
 * @param entries 与行一一对应的输入（顺序 = 轨道顺序）
 * @returns 与 `entries` 等长的起点毫秒数组
 */
export function resolveVirtualLineStarts(
  entries: readonly VirtualLineStartInput[],
): number[] {
  const sortedStarts = entries
    .map((item) => (item.times.length > 0 ? item.times[0] : null))
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b)

  // 未打轴的块排在最后一块已打轴块之后，按 DEFAULT_BLOCK_MS 依次右移占位；
  // 没有任何已打轴块时基准退化为 0，并保持原有「首块从 0 起」的退化行为
  const hasTimed = sortedStarts.length > 0
  const untimedBaseMs = hasTimed ? sortedStarts[sortedStarts.length - 1] : 0
  let untimedIndex = 0

  return entries.map((item) => {
    if (item.times.length === 0) {
      const startMs = untimedBaseMs + (untimedIndex + (hasTimed ? 1 : 0)) * DEFAULT_BLOCK_MS
      untimedIndex += 1
      return startMs
    }
    return item.times[0]
  })
}

/**
 * 解析一行的字级虚拟时间：首字落在行级起点，后续每个字依次 +`gapMs`。
 *
 * 只用于渲染排布，不写回 `wordTimestamps`、不进日志 / 导出 / 选择判定。
 *
 * @param lineTimeMs 该行渲染用起点（含行级虚拟值）
 * @param wordCount 该行字级数量
 * @param gapMs 字级间隔，默认取切分歌词时的 {@link WORD_CUT_DEFAULT_GAP_MS}
 * @returns 长度 = `wordCount` 的时间数组
 */
export function resolveWordVirtualTimes(
  lineTimeMs: number,
  wordCount: number,
  gapMs = WORD_CUT_DEFAULT_GAP_MS,
): number[] {
  return Array.from({ length: wordCount }, (_, index) => lineTimeMs + index * gapMs)
}
