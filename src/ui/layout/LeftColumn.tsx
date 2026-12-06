import { LyricBlockPanel } from '../components/LyricBlockPanel'
import { TimelineStrip } from '../timeline/TimelineStrip'

/**
 * 左侧主区域：时间轴条 + 歌词块清单。
 *
 * 组件语义是「主内容列」：由于设置项 `sidebarPosition` 可把侧栏切到左侧，
 * 本列的视觉位置也可能在右侧（此时名字与实际方位不符）。
 * 待全部 UI 重构（2c / 轮 3）闭环后统一改名，本轮不动。
 *
 * 自身 `flex-1 min-w-0`：只要还在父级 flex 行里，就无条件吃掉剩余宽度，
 * 右侧侧栏（展开 / 收起）如何变化都不影响它拿满剩余空间。
 *
 * ## 高度分配
 * 上区（`data-column-top`：时间轴条）用内联 `flex-basis` 百分比锁死 58%
 * （保持原有 1.4 : 1 的观感），下区 `LyricBlockPanel` 靠自身的 `flex-1`
 * 吃掉剩余高度。
 *
 * 这里刻意**不引入 grid**：`grid-template-rows` 的 `1fr` 轨道下限是 `auto`，
 * 任何一层漏掉 `min-h-0` 都会被内容撑开（同 `ThreeColumnLayout` 的取向）。
 *
 * 窄屏的结构（画布常驻 + 分割线 + 双页横滑）已整体迁到 `MobileWorkspace`，
 * 本组件只保留桌面路径。
 */
export function LeftColumn() {
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 md:gap-3">
      {/* 左上：时间轴条，高度由内联 flex-basis 固定为 58% */}
      <div data-column-top className="flex min-h-0 flex-col" style={{ flex: '0 0 58%' }}>
        <TimelineStrip />
      </div>
      {/* 左下：歌词块清单，吃掉剩余高度（PanelFrame 自带卡片样式与内部滚动） */}
      <LyricBlockPanel />
    </section>
  )
}
