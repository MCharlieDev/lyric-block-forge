import { useState } from 'react'
import { useAdapters } from '../context/AdapterContext'
import { useEditorStore } from '../stores/editorStore'
import {
  moveSelection,
  nudgeSelection,
  seekPlayhead,
  stampAtCursor,
  togglePlayback,
} from '../utils/editorCommands'
import { formatDuration } from '../utils/format'

/**
 * 移动端「操作」面板。
 *
 * 装在 `MobileToolbar` 的 `BottomSheet` 里，把桌面端散落在播放条 / 时间轴上的
 * 关键动作收拢成一块触屏友好的面板：
 *
 * 1. 顶排：音量圆钮、速率圆钮、内联播放条（当前时间 + 进度滑杆 + 总时长）；
 * 2. 展开层：音量竖式滑条与速率档位互斥，同一时刻最多展开一个；
 * 3. 三列主区：播放 / 方向键 / 打轴，宽比 3:4:3。
 *
 * ## 与桌面入口等价
 * 所有动作都调 `editorCommands` 里的**同一个函数**（不在这里另写一套逻辑），
 * 因此按钮与快捷键 / 桌面按钮的行为不会分叉。
 *
 * ## 缩放的去向
 * 缩放不再走面板按钮，改由后续「双指缩放波形图」承担，故这里不再引用
 * `zoomActiveTimeline`（桥接函数仍保留导出，供别处使用）。
 */

/** 可选的播放速率（与 `PlaybackBar` 同口径，刻意不跨组件导出以免耦合）。 */
const RATE_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2]

/** 展开层标识：音量 / 速率互斥，`null` 表示都收起。 */
type Popover = 'volume' | 'rate' | null

/** 按键公共样式：触屏目标 ≥ 44px，禁掉长按选中文字与双击缩放。 */
const BUTTON_BASE =
  'select-none touch-manipulation border border-divider bg-canvas text-neutral-200 transition-colors active:bg-panel disabled:opacity-40'
const BUTTON_CLASS = `${BUTTON_BASE} rounded-lg`
const ROUND_BUTTON_CLASS = `${BUTTON_BASE} flex h-10 w-10 shrink-0 items-center justify-center rounded-full`

/**
 * 顶排内联播放条：当前时间 + 进度滑杆 + 总时长。
 *
 * 宽度不足时隐藏总时长、保留当前时间；无音频时滑杆禁用。
 * 逻辑复用 `seekPlayhead` / `formatDuration`，与桌面 `PlaybackBar` 同源。
 */
function SeekBar() {
  const adapters = useAdapters()
  const playback = useEditorStore((state) => state.playback)
  const audioAsset = useEditorStore((state) => state.audioAsset)
  const durationMs = audioAsset?.durationMs ?? 0
  const hasAudio = audioAsset !== null && durationMs > 0

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <span className="shrink-0 font-mono text-[11px] tabular-nums text-neutral-400">
        {formatDuration(playback.playheadMs)}
      </span>
      <input
        type="range"
        data-op-seek
        min={0}
        max={hasAudio ? durationMs : 1}
        step={10}
        value={Math.min(playback.playheadMs, hasAudio ? durationMs : 1)}
        onChange={(event) => seekPlayhead(adapters, Number(event.target.value))}
        disabled={!hasAudio}
        aria-label="播放进度"
        className="min-w-0 flex-1 accent-accent disabled:opacity-40"
      />
      <span className="hidden shrink-0 font-mono text-[10px] tabular-nums text-neutral-600 min-[360px]:inline">
        {hasAudio ? formatDuration(durationMs) : '--:--.---'}
      </span>
    </div>
  )
}

/**
 * 移动端操作面板。
 */
export function OperationPanel() {
  const adapters = useAdapters()
  const playback = useEditorStore((state) => state.playback)
  const audioAsset = useEditorStore((state) => state.audioAsset)
  const setRate = useEditorStore((state) => state.setRate)
  const setVolume = useEditorStore((state) => state.setVolume)

  /** 展开层：音量 / 速率二选一（点另一个自动切换，再点自己收起） */
  const [openPopover, setOpenPopover] = useState<Popover>(null)

  const togglePopover = (next: Exclude<Popover, null>): void => {
    setOpenPopover((current) => (current === next ? null : next))
  }

  return (
    <div data-operation-panel className="flex flex-col gap-3 pt-2 text-neutral-200">
      {/* 顶排：音量圆钮 + 速率圆钮 + 播放条；弹层以本行为定位锚点向下展开 */}
      <div className="relative flex min-h-[40px] items-center gap-2">
        <button
          type="button"
          data-op-action="volume"
          onClick={() => togglePopover('volume')}
          aria-expanded={openPopover === 'volume'}
          aria-label="音量"
          className={`${ROUND_BUTTON_CLASS} text-neutral-400`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-[18px] w-[18px]"
          >
            {/* 喇叭 + 两道声波 */}
            <path d="M11 5 6.5 9H3v6h3.5L11 19z" />
            <path d="M15.5 8.8a4.5 4.5 0 0 1 0 6.4M18.5 6a8.5 8.5 0 0 1 0 12" />
          </svg>
        </button>

        <button
          type="button"
          data-op-action="rate"
          onClick={() => togglePopover('rate')}
          aria-expanded={openPopover === 'rate'}
          aria-label="播放速率"
          className={`${ROUND_BUTTON_CLASS} text-xs tabular-nums`}
        >
          {playback.rate}x
        </button>

        <SeekBar />

        {/* 音量：竖式滑条（写模式 + 自下而上），高约 120px */}
        {openPopover === 'volume' && (
          <div
            data-op-popover="volume"
            className="absolute left-0 top-full z-20 mt-2 flex items-center justify-center rounded-lg border border-divider bg-panel p-3 shadow-lg"
          >
            <input
              type="range"
              data-op-volume
              min={0}
              max={1}
              step={0.01}
              value={playback.volume}
              onChange={(event) => setVolume(Number(event.target.value))}
              aria-label="音量"
              style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
              className="h-[120px] w-8 accent-accent"
            />
          </div>
        )}

        {/* 速率：6 档 chip，点档写入并收起 */}
        {openPopover === 'rate' && (
          <div
            data-op-popover="rate"
            data-op-rate-menu
            className="absolute left-0 top-full z-20 mt-2 grid w-48 grid-cols-3 gap-2 rounded-lg border border-divider bg-panel p-3 shadow-lg"
          >
            {RATE_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                data-op-rate={rate}
                onClick={() => {
                  setRate(rate)
                  setOpenPopover(null)
                }}
                className={`${BUTTON_CLASS} py-2 text-xs tabular-nums ${
                  rate === playback.rate ? 'border-accent text-accent' : ''
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 三列主区：播放 / D-pad / 打轴，宽比 3:4:3；整行高 ≈ 中间列宽（10:4） */}
      <div data-op-main-grid className="grid aspect-[10/4] grid-cols-[3fr_4fr_3fr] gap-2">
        <button
          type="button"
          data-op-action="play"
          onClick={() => togglePlayback(adapters)}
          disabled={audioAsset === null}
          className={`${BUTTON_CLASS} flex h-full w-full items-center justify-center whitespace-nowrap px-1 text-[clamp(0.875rem,4vw,1.125rem)] font-medium`}
        >
          {playback.isPlaying ? '暂停' : '播放'}
        </button>

        {/* D-pad：3×3，上下左右占边中格，中心留空 */}
        <div className="grid h-full w-full grid-cols-3 grid-rows-3 gap-1">
          <button
            type="button"
            data-op-action="up"
            onClick={() => moveSelection(-1)}
            aria-label="上一行"
            className={`${BUTTON_CLASS} col-start-2 row-start-1 flex items-center justify-center text-[clamp(1rem,5vw,1.5rem)]`}
          >
            ↑
          </button>
          <button
            type="button"
            data-op-action="left"
            onClick={() => nudgeSelection(-10)}
            aria-label="选中行前移"
            className={`${BUTTON_CLASS} col-start-1 row-start-2 flex items-center justify-center text-[clamp(1rem,5vw,1.5rem)]`}
          >
            ←
          </button>
          <button
            type="button"
            data-op-action="right"
            onClick={() => nudgeSelection(10)}
            aria-label="选中行后移"
            className={`${BUTTON_CLASS} col-start-3 row-start-2 flex items-center justify-center text-[clamp(1rem,5vw,1.5rem)]`}
          >
            →
          </button>
          <button
            type="button"
            data-op-action="down"
            onClick={() => moveSelection(1)}
            aria-label="下一行"
            className={`${BUTTON_CLASS} col-start-2 row-start-3 flex items-center justify-center text-[clamp(1rem,5vw,1.5rem)]`}
          >
            ↓
          </button>
        </div>

        <button
          type="button"
          data-op-action="stamp"
          onClick={() => stampAtCursor(adapters)}
          className={`${BUTTON_CLASS} flex h-full w-full items-center justify-center whitespace-nowrap px-1 text-[clamp(0.875rem,4vw,1.125rem)] font-medium`}
        >
          打轴
        </button>
      </div>
    </div>
  )
}
