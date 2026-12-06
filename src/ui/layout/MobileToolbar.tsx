import { useState } from 'react'
import { BottomSheet } from '../components/BottomSheet'
import { LogPanel } from '../components/LogPanel'

/** 下半部横滑的双页标识；切页状态由 `MobileWorkspace` 持有。 */
export type MobilePage = 'lyrics' | 'op'

interface MobileToolbarProps {
  page: MobilePage
  onPageChange: (page: MobilePage) => void
}

/**
 * 窄屏底部三键工具栏：日志 | 歌词 | 操作。
 *
 * - 「日志」仍打开底部抽屉（`BottomSheet` + `LogPanel`，逻辑与旧版一致）；
 * - 「歌词」/「操作」切换下半部 pager 的页面，切页同时收起日志抽屉，
 *   避免抽屉压在新页面上方；
 * - 当前页按钮 `text-accent`，另一页 `text-neutral-400`。
 *
 * 布局口径：作为 `MobileWorkspace` 根 flex 列的**流内子项**（`shrink-0`），
 * 由 Flex 压缩 pager 的高度，而不是 fixed 悬浮覆盖。因此：
 * - 主内容不需要额外 `padding-bottom` 让位；
 * - 安全区（`env(safe-area-inset-bottom)`）仍由 `index.css` 的根节点内边距承担，
 *   本组件**不再叠加** `padding-bottom`，避免双份留白。
 *
 * 图标沿用 `ActivityBar` 的内联 SVG 风格（`currentColor` + 线性描边），
 * 不引入图标库；按钮提示用 `title`，窄屏下面板空间优先，不写可见文字。
 */
export function MobileToolbar({ page, onPageChange }: MobileToolbarProps) {
  const [isLogOpen, setIsLogOpen] = useState(false)

  const navClass = (target: MobilePage): string =>
    `flex h-full flex-1 items-center justify-center transition-colors hover:text-neutral-200 active:text-accent ${
      page === target ? 'text-accent' : 'text-neutral-400'
    }`

  const switchPage = (target: MobilePage): void => {
    // 先关抽屉再切页：抽屉是覆盖层，留着会在新页面上方悬空
    setIsLogOpen(false)
    onPageChange(target)
  }

  return (
    <>
      <nav
        data-mobile-toolbar
        className="relative z-[60] flex h-12 shrink-0 items-center border-t border-divider bg-panel"
      >
        <button
          type="button"
          title="日志"
          onClick={() => setIsLogOpen((v) => !v)}
          className="flex h-full flex-1 items-center justify-center text-neutral-400 transition-colors hover:text-neutral-200 active:text-accent"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
          >
            {/* 日志 / 列表图标：三个列表项 + 行首圆点（与 ActivityBar 同源） */}
            <path d="M9 6h11M9 12h11M9 18h11" />
            <path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
          </svg>
        </button>

        <button
          type="button"
          data-mobile-nav="lyrics"
          title="歌词"
          onClick={() => switchPage('lyrics')}
          className={navClass('lyrics')}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
          >
            {/* 歌词图标：二分音符 + 歌词行 */}
            <path d="M9 18V6l10-2v12" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="16" cy="16" r="3" />
          </svg>
        </button>

        <button
          type="button"
          data-mobile-nav="op"
          title="操作"
          onClick={() => switchPage('op')}
          className={navClass('op')}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
          >
            {/* 四向键 / 十字准星：外圈准星 + 四向刻度 */}
            <circle cx="12" cy="12" r="3.2" />
            <path d="M12 3v4.2M12 16.8V21M3 12h4.2M16.8 12H21" />
          </svg>
        </button>
      </nav>

      {/* 日志：填满抽屉并由列表自行滚动；打开即全展开，保证筛选弹层完整可见 */}
      <BottomSheet open={isLogOpen} onClose={() => setIsLogOpen(false)} fill defaultStop="full">
        <LogPanel variant="sheet" />
      </BottomSheet>
    </>
  )
}
