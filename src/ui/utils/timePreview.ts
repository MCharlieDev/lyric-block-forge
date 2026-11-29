import { formatTimecode } from './format'

/**
 * 拖拽期间的时间戳预览（零 React 重渲染）。
 *
 * 拖动行级块时，轨道平面靠 `translate3d` 直接写 DOM 位移、刻意不触发 React 重渲染
 * （见 LyricTrack 的 moveNodes）。若预览靠 store 状态 + setState，会把这条性能设计推掉。
 * 因此预览只做一件事：按整体位移直接改写 `[data-preview-time]` 节点的 `textContent`。
 */

/** 一条预览记录：节点、开始时的基准毫秒、开始时的原文（取消时写回）。 */
interface PreviewEntry {
  el: HTMLElement
  baseMs: number
  text: string
}

/** 模块内唯一缓存；begin 时整体替换，因此可重入。 */
let entries: PreviewEntry[] = []

/**
 * 收集可预览的时间码节点。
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
    const raw = el.dataset.baseMs
    if (raw === undefined || raw === '') return
    const baseMs = Number(raw)
    if (!Number.isFinite(baseMs)) return
    entries.push({ el, baseMs, text: el.textContent ?? '' })
  })
}

/**
 * 按整体位移刷新预览文本。每个节点用自己的基准毫秒加同一个位移。
 *
 * @param deltaMs 本次拖拽的整体位移（毫秒）
 */
export function updateTimePreview(deltaMs: number): void {
  for (const entry of entries) {
    entry.el.textContent = formatTimecode(entry.baseMs + deltaMs)
  }
}

/**
 * 结束预览。
 *
 * @param restore 取消路径为 `true`（写回开始时的原文）；
 *                提交路径为 `false`（只清空缓存，真值交给随后的 store 更新与 React 重渲染）。
 */
export function endTimePreview(restore: boolean): void {
  if (restore) {
    for (const entry of entries) entry.el.textContent = entry.text
  }
  entries = []
}
