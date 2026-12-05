import { formatMiniTime, formatTimecode } from './format'

/**
 * 拖拽期间的时间戳预览（零 React 重渲染）。
 *
 * 拖动行级块时，轨道平面靠 `translate3d` 直接写 DOM 位移、刻意不触发 React 重渲染
 * （见 LyricTrack 的 moveNodes）。若预览靠 store 状态 + setState，会把这条性能设计推掉。
 * 因此预览只做一件事：按整体位移直接改写 `[data-preview-time]` 节点的 `textContent`。
 */

/** 预览文本格式：块头 / 列表时间列用完整时间码，字卡用紧凑格式。 */
export type PreviewFormat = 'timecode' | 'mini'

/** 一条预览记录：节点、开始时的基准毫秒、格式、开始时的原文（取消时写回）。 */
interface PreviewEntry {
  el: HTMLElement
  baseMs: number
  format: PreviewFormat
  text: string
}

/** 模块内唯一缓存；begin 时整体替换，因此可重入。 */
let entries: PreviewEntry[] = []

function formatPreview(ms: number, format: PreviewFormat): string {
  return format === 'mini' ? formatMiniTime(ms) : formatTimecode(ms)
}

/** 从节点的 data 属性读基准毫秒与格式；基准非法返回 null。 */
function readEntry(el: HTMLElement): PreviewEntry | null {
  const raw = el.dataset.baseMs
  if (raw === undefined || raw === '') return null
  const baseMs = Number(raw)
  if (!Number.isFinite(baseMs)) return null
  const format: PreviewFormat = el.dataset.previewFormat === 'mini' ? 'mini' : 'timecode'
  return { el, baseMs, format, text: el.textContent ?? '' }
}

/**
 * 收集 scope 范围内可预览的时间码节点。
 *
 * @param scope 参与本次拖拽的行 ID；缺省时收集页面上全部节点。
 *              传入时只收集这些行对应的歌词块与列表行内的节点 ——
 *              拖动 n 行时其余行并不移动，若全局改写会让整页时间码一起跳。
 */
export function beginTimePreview(scope?: readonly string[]): void {
  entries = []
  const wanted = scope === undefined ? null : new Set(scope)
  const nodes = document.querySelectorAll<HTMLElement>('[data-preview-time]')
  nodes.forEach((el) => {
    if (wanted !== null) {
      const host = el.closest<HTMLElement>('[data-lyric-block], [data-line-row]')
      const hostId = host?.dataset.lineId ?? host?.dataset.lineRow ?? null
      if (hostId === null || !wanted.has(hostId)) return
    }
    const entry = readEntry(el)
    if (entry !== null) entries.push(entry)
  })
}

/**
 * 直接以调用方给定的节点开始预览（不按容器筛）。
 *
 * 字卡拖动只涉及单个字卡、行首拖动要跨块收集本行字卡，scope 的「行」粒度不够用。
 */
export function beginTimePreviewFor(nodes: readonly HTMLElement[]): void {
  entries = []
  for (const el of nodes) {
    const entry = readEntry(el)
    if (entry !== null) entries.push(entry)
  }
}

/**
 * 按整体位移刷新预览文本。每个节点用自己的基准毫秒加同一个位移。
 *
 * @param deltaMs 本次拖拽的整体位移（毫秒）
 */
export function updateTimePreview(deltaMs: number): void {
  for (const entry of entries) {
    entry.el.textContent = formatPreview(entry.baseMs + deltaMs, entry.format)
  }
}

/**
 * 按绝对值刷新预览文本（行首拖动写的是新时间点而非增量）。
 *
 * @param resolve 由基准毫秒（与格式）求目标时间；负向同样由调用方夹到 0
 */
export function updateTimePreviewAbsolute(
  resolve: (baseMs: number, format: PreviewFormat) => number,
): void {
  for (const entry of entries) {
    entry.el.textContent = formatPreview(resolve(entry.baseMs, entry.format), entry.format)
  }
}

/**
 * 结束预览。
 *
 * @param restore 取消路径为 `true`（按 format 写回开始时的原文）；
 *                提交路径为 `false`（只清空缓存，真值交给随后的 store 更新与 React 重渲染）。
 */
export function endTimePreview(restore: boolean): void {
  if (restore) {
    for (const entry of entries) entry.el.textContent = entry.text
  }
  entries = []
}
