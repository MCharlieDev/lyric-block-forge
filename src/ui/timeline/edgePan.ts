import { EDGE_PAN_MAX_SPEED_PX_PER_S, EDGE_ZONE_PX } from './constants'

/**
 * 指针贴边自动滚的速度（px/ms，带符号：正 = 视口向未来方向平移，负 = 向过去）。
 *
 * 播放头拖动与歌词块拖动共用同一套边缘判定与速度曲线：
 * 指针落在视口左右各 `EDGE_ZONE_PX` 的触发带内才生效，越界越深越快，
 * 最大速度为 `EDGE_PAN_MAX_SPEED_PX_PER_S`；中间区域返回 0。
 */
export function edgePanSpeed(
  pointerX: number,
  viewportLeft: number,
  viewportWidth: number,
): number {
  if (viewportWidth <= 0) return 0
  const x = pointerX - viewportLeft
  const left = x < EDGE_ZONE_PX
  const right = x > viewportWidth - EDGE_ZONE_PX
  if (!left && !right) return 0
  const overshoot = left ? EDGE_ZONE_PX - x : x - (viewportWidth - EDGE_ZONE_PX)
  const t = Math.min(1, Math.max(0, overshoot / EDGE_ZONE_PX))
  const speedPxPerMs = (t * EDGE_PAN_MAX_SPEED_PX_PER_S) / 1000
  return left ? -speedPxPerMs : speedPxPerMs
}
