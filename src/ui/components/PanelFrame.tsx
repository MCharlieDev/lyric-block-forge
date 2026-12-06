import type { ReactNode } from 'react'

/** 面板容器属性。 */
interface PanelFrameProps {
  /** 面板标题 */
  title: string
  /** 标题右侧的补充说明 */
  hint?: string
  /** 标题栏左侧组内、标题与 hint 之后的附加内容 */
  headerLead?: ReactNode
  /** 标题栏右侧的操作区 */
  actions?: ReactNode
  /** 追加的样式类 */
  className?: string
  /** 移动端去卡片：去掉外框 / 圆角 / 底色与标题栏分隔线 */
  flat?: boolean
  /** 面板内容 */
  children: ReactNode
}

/**
 * 面板外壳：统一卡片容器（圆角 / 边框 / 半透明背景）与标题栏，避免各面板重复写样式。
 * 内容区自带 `overflow-auto`，滚动条只出现在面板内部。
 * 属于纯展示组件，不含任何业务逻辑。
 */
export function PanelFrame({
  title,
  hint,
  headerLead,
  actions,
  className = '',
  flat = false,
  children,
}: PanelFrameProps) {
  // flat=false 的结构类与旧实现逐字符一致（R4 只把底色 /50 改实心，尺寸未动）
  const outerClass = flat
    ? 'flex min-h-0 flex-col overflow-hidden'
    : 'flex min-h-0 flex-col overflow-hidden rounded-lg border border-divider bg-panel'
  const headerClass = flat
    ? 'flex shrink-0 items-center justify-between gap-2 px-3 pb-1 pt-2'
    : 'flex shrink-0 items-center justify-between gap-2 border-b border-divider px-3 py-1.5'
  // 移动端 flat 时声明纵向手势：内容滚动容器默认 touch-action:auto 会盖掉 pager 的横滑
  const contentClass = flat ? 'min-h-0 flex-1 overflow-auto touch-pan-y' : 'min-h-0 flex-1 overflow-auto'
  return (
    <div className={`${outerClass} ${className}`}>
      <header className={headerClass}>
        <div className="flex items-baseline gap-2">
          <h2 className="shrink-0 whitespace-nowrap text-xs font-medium text-neutral-200">{title}</h2>
          {hint ? <span className="text-[11px] text-neutral-500">{hint}</span> : null}
          {headerLead ? <div className="flex items-center gap-1.5 self-center">{headerLead}</div> : null}
        </div>
        {actions ? <div className="flex items-center gap-1">{actions}</div> : null}
      </header>
      <div className={contentClass}>{children}</div>
    </div>
  )
}
