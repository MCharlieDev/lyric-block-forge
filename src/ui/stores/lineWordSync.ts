/** 一批字级时间改写（字下标 + 新毫秒值）。 */
export interface WordTimeChange {
  wordIndex: number
  timeMs: number
}

/**
 * 计算「写完这批字级时间后，行级应取什么值」。
 *
 * 不变量：有字级 ⇒ 行级 = min(行级, 全部字级时间)；行级为空时取全部字级的最小值。
 * 行级只会被字级往前拉（变小），不会被字级往后推——把字级推平到新行首是
 * `setLineStartWithPush` 的职责，方向与本函数相反。
 *
 * @param currentLineTimeMs 当前行级时间；未打轴为 `null`
 * @param currentWordTimes 当前全部字级时间；未打轴的元素为 `null`
 * @param changes 本次要写入的字级时间；越界下标忽略、不补位
 * @returns 行级应取的值；没有任何字级时间时原样返回 `currentLineTimeMs`
 */
export function resolveSyncedLineTime(
  currentLineTimeMs: number | null,
  currentWordTimes: ReadonlyArray<number | null>,
  changes: readonly WordTimeChange[],
): number | null {
  const merged = [...currentWordTimes]
  for (const change of changes) {
    if (
      !Number.isInteger(change.wordIndex) ||
      change.wordIndex < 0 ||
      change.wordIndex >= merged.length
    ) {
      continue
    }
    merged[change.wordIndex] = change.timeMs
  }

  let min: number | null = null
  for (const timeMs of merged) {
    if (timeMs === null || !Number.isFinite(timeMs)) continue
    if (min === null || timeMs < min) min = timeMs
  }

  if (min === null) return currentLineTimeMs
  if (currentLineTimeMs === null) return min
  return Math.min(currentLineTimeMs, min)
}
