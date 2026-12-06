import { useEffect, useMemo, useRef } from 'react'
import { getReplayedLineTimes, type LyricLine } from '@core'
import { selectVisibleLines, useEditorStore } from '../stores/editorStore'

/**
 * 移动端操作页顶部的提词区。
 *
 * 固定 96px，按可见行顺序展示三行上下文：上一句 / 当前句 / 下一句。
 * - 上一句、下一句单行省略（truncate），只做参考不抢注意力；
 * - 当前句横向可滚；行内有字级时按 `line.wordTimestamps` 内联切块，
 *   选中的字块（`selection.wordIndices`）高亮；
 * - 已打轴的行在滚动区外带「已打轴」小标志，不随内容横向滚动。
 *
 * 当前行只认 `selection.activeLineId`，与播放头无关；本组件也不滚动列表，
 * 只在选中字块变化时把该块滚进视野。
 */
export function Prompter() {
  const document = useEditorStore((state) => state.document)
  const replay = useEditorStore((state) => state.replay)
  // 订阅 document / replay 两个稳定引用，派生放在 useMemo 里：
  // 直接订阅派生数组会每次返回新引用，导致无限重渲染
  const lines = useMemo(() => selectVisibleLines(document, replay), [document, replay])
  const activeLineId = useEditorStore((state) => state.selection.activeLineId)
  const wordIndices = useEditorStore((state) => state.selection.wordIndices)
  const selectedWords = useMemo(() => new Set(wordIndices), [wordIndices])
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const index = lines.findIndex((line) => line.id === activeLineId)
  const prev = index > 0 ? lines[index - 1] : null
  const current = index >= 0 ? lines[index] : null
  const next = index >= 0 ? lines[index + 1] ?? null : null

  // 选中的字块滚进视野。页 1 不是当前页时（aria-hidden=true）直接跳过，
  // 否则会对隐藏页做一次滚动，翻回来时位置是错的。
  useEffect(() => {
    const container = scrollRef.current
    if (container === null) return
    if (container.closest('[data-mobile-page]')?.getAttribute('aria-hidden') === 'true') return
    const target = container.querySelector<HTMLElement>(
      '[data-prompter-word][data-selected="true"]',
    )
    if (target === null) return
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeLineId, wordIndices])

  /** 已打轴标志：固定在行容器内、滚动容器之外，badge 不随内容横滚。 */
  const stamped = (line: LyricLine | null) =>
    line !== null && getReplayedLineTimes(replay, line.id).length > 0 ? (
      <span
        data-prompter-stamped
        className="shrink-0 rounded bg-white/5 px-1 text-[10px] leading-4 text-neutral-400"
      >
        已打轴
      </span>
    ) : null

  return (
    <div
      data-prompter
      className="flex h-24 shrink-0 flex-col justify-center gap-1 bg-panel px-3 shadow-inner-line-b"
    >
      <div
        data-prompter-line="prev"
        className="flex h-6 shrink-0 items-center gap-2 text-xs text-neutral-500"
      >
        <span className="min-w-0 flex-1 truncate">{prev?.text ?? ''}</span>
        {stamped(prev)}
      </div>

      <div
        data-prompter-line="current"
        className="flex h-6 shrink-0 items-center gap-2 text-sm font-medium text-neutral-100"
      >
        <div ref={scrollRef} data-prompter-scroll className="min-w-0 flex-1 overflow-x-auto scroll-px-6">
          {current === null ? null : current.wordTimestamps.length > 0 ? (
            // 字块之间只用 gap 做视觉间隔，不改 word.text（demo 数据本身不含空格）
            <div className="flex h-6 w-max items-center gap-1">
              {current.wordTimestamps.map((word, wordIndex) => {
                const selected = selectedWords.has(wordIndex)
                return (
                  <span
                    key={`${current.id}-${wordIndex}`}
                    data-prompter-word
                    data-word-index={wordIndex}
                    data-selected={selected ? 'true' : 'false'}
                    className={`shrink-0 rounded px-1.5 leading-6 ${
                      selected ? 'bg-accent/20 text-accent' : 'text-neutral-100'
                    }`}
                  >
                    {word.text}
                  </span>
                )
              })}
            </div>
          ) : (
            <span className="block whitespace-nowrap">{current.text}</span>
          )}
        </div>
        {stamped(current)}
      </div>

      <div
        data-prompter-line="next"
        className="flex h-6 shrink-0 items-center gap-2 text-xs text-neutral-500"
      >
        <span className="min-w-0 flex-1 truncate">{next?.text ?? ''}</span>
        {stamped(next)}
      </div>
    </div>
  )
}
