import { SNAP_PX } from './constants'

export function nextGreater(sorted: number[], value: number): number | null {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (sorted[mid] <= value) low = mid + 1
    else high = mid
  }
  return low < sorted.length ? sorted[low] : null
}

/** 一次吸附的结果。 */
export interface SnapResult {
  /** 贴齐后的像素位移（未命中时即原始位移）。 */
  offsetPx: number
  /** 命中的目标时间（毫秒）；未命中为 `null`。 */
  snappedMs: number | null
}

/**
 * 把原始位移吸附到最近的候选时间上（与既有单块拖动同口径）。
 *
 * 判定在"块的起点时间"上做：候选起点 = 起点 + 位移换算的时间，
 * 取距离最近且不超过 {@link SNAP_PX} 换算出的毫秒数的候选；
 * 命中则返回贴到该候选所需的像素偏移与命中的目标时间，未命中原样返回原始位移。
 */
export function snapOffsetPx(
  rawPx: number,
  startMs: number,
  targetsMs: readonly number[],
  pixelsPerMs: number,
): SnapResult {
  if (targetsMs.length === 0 || pixelsPerMs <= 0) return { offsetPx: rawPx, snappedMs: null }
  const candidateStartMs = startMs + rawPx / pixelsPerMs
  const thresholdMs = SNAP_PX / pixelsPerMs
  let bestMs: number | null = null
  let bestDistanceMs = Number.POSITIVE_INFINITY
  for (const target of targetsMs) {
    const distanceMs = Math.abs(target - candidateStartMs)
    if (distanceMs < bestDistanceMs) {
      bestDistanceMs = distanceMs
      bestMs = target
    }
  }
  if (bestMs === null || bestDistanceMs > thresholdMs) return { offsetPx: rawPx, snappedMs: null }
  return { offsetPx: (bestMs - startMs) * pixelsPerMs, snappedMs: bestMs }
}
