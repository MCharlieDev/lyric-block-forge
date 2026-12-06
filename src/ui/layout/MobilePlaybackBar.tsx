import { useMemo } from 'react'
import { isRevertable } from '@core'
import { useAdapters } from '../context/AdapterContext'
import { useEditorStore } from '../stores/editorStore'
import { togglePlayback } from '../utils/editorCommands'
import { formatDuration } from '../utils/format'

/**
 * 移动端列表页顶部的精简播放条。
 *
 * 只保留 ▶/⏸、当前 / 总时长、撤销 / 重做；进度滑块、打轴、速率、音量都
 * 属于其它页 / 抽屉。底边用 R1 的内描边 token，不写 border、不加圆角，
 * 避免把列表页重新做成卡片。
 */
export function MobilePlaybackBar() {
  const adapters = useAdapters()
  const playback = useEditorStore((state) => state.playback)
  const audioAsset = useEditorStore((state) => state.audioAsset)
  const log = useEditorStore((state) => state.log)
  const redoEntryIds = useEditorStore((state) => state.redoEntryIds)
  const undoLastAction = useEditorStore((state) => state.undoLastAction)
  const redoLastAction = useEditorStore((state) => state.redoLastAction)

  const durationMs = audioAsset?.durationMs ?? 0
  const hasAudio = audioAsset !== null && durationMs > 0

  const canUndo = useMemo(
    () => log.entries.some((entry) => entry.status === 'active' && isRevertable(entry.kind)),
    [log],
  )
  // 只在重做栈与日志的交集里找，旧 id 失效时按钮自然禁用
  const canRedo = useMemo(() => {
    if (redoEntryIds.length === 0) return false
    const undoneIds = new Set(
      log.entries.filter((entry) => entry.status === 'undone').map((entry) => entry.id),
    )
    return redoEntryIds.some((entryId) => undoneIds.has(entryId))
  }, [log, redoEntryIds])

  const timeText = `${formatDuration(playback.playheadMs)} / ${
    hasAudio ? formatDuration(durationMs) : '--:--.---'
  }`

  return (
    <div
      data-mobile-playbar
      className="flex h-11 shrink-0 items-center gap-2 bg-panel px-3 shadow-inner-line-b"
    >
      <button
        data-mobile-play
        type="button"
        title={playback.isPlaying ? '暂停' : '播放'}
        aria-label={playback.isPlaying ? '暂停' : '播放'}
        disabled={!hasAudio}
        onClick={() => togglePlayback(adapters)}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-neutral-200 disabled:opacity-40"
      >
        {playback.isPlaying ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1" />
            <rect x="14" y="4" width="4" height="16" rx="1" />
          </svg>
        ) : (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M7 4.5v15a1 1 0 0 0 1.5.86l13-7.5a1 1 0 0 0 0-1.72l-13-7.5A1 1 0 0 0 7 4.5Z" />
          </svg>
        )}
      </button>

      <span
        data-mobile-time
        className="min-w-0 flex-1 truncate font-mono text-[11px] tabular-nums text-neutral-400"
      >
        {timeText}
      </span>

      <button
        data-mobile-undo
        type="button"
        title="撤销"
        aria-label="撤销"
        disabled={!canUndo}
        onClick={() => undoLastAction()}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-neutral-300 disabled:opacity-40"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h9a7 7 0 0 1 0 14h-3" />
        </svg>
      </button>

      <button
        data-mobile-redo
        type="button"
        title="重做"
        aria-label="重做"
        disabled={!canRedo}
        onClick={() => redoLastAction()}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-neutral-300 disabled:opacity-40"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m15 14 5-5-5-5" />
          <path d="M20 9h-9a7 7 0 0 0 0 14h3" />
        </svg>
      </button>
    </div>
  )
}
