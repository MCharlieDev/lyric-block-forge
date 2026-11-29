import { FOLLOW_TARGET_RATIO, FOLLOW_TRIGGER_RATIO } from './constants'

/** 窄屏断点：与 `matchMedia('(max-width: 767px)')` 同口径（含 767）。 */
export const NARROW_VIEWPORT_MAX_WIDTH_PX = 767

export interface FollowRatios {
  /** 自动跟随后播放头落在视口的比例（复位位置）。 */
  target: number
  /** 播放头越过视口的该比例时触发自动跟随（翻页触发）。 */
  trigger: number
}

/**
 * 按视口宽度取自动跟随比例。
 *
 * 窄屏 1.5 : 7 : 1.5（左 15% 空白、中 70% 播放区、右 15% 空白）；
 * 桌面维持 `constants.ts` 的 0.2 / 0.8。
 */
export function followRatiosFor(viewportWidthPx: number): FollowRatios {
  if (viewportWidthPx > 0 && viewportWidthPx <= NARROW_VIEWPORT_MAX_WIDTH_PX) {
    return { target: 0.15, trigger: 0.85 }
  }
  return { target: FOLLOW_TARGET_RATIO, trigger: FOLLOW_TRIGGER_RATIO }
}
