import {
  deriveVisibleLines, filterEntries, getReplayedLineTimes, getReplayedWordTime, serializeLrc,
  type LyricDocument, type LyricLine, type OperationLog,
  type OperationLogEntry, type ReplayState, type Timestamp,
} from '@core'
import type { LogViewState } from './editorTypes'

/**
 * 读取当前"可见行"。
 *
 * 可见行 = 文档行剔除被移除的、套上文本覆盖层、并抹掉被清空的字级。
 * 消费方必须"订阅 `document` / `replay` 两个稳定引用 + `useMemo`"调用本函数，
 * 不能写成 `useEditorStore((state) => selectVisibleLines(state.document, state.replay))` ——
 * 那会在每次 render 返回新数组，触发无限重渲染。
 *
 * @param document 当前文档
 * @param replay 回放结果
 * @returns 可见行数组（保持文档原有顺序）
 */
export function selectVisibleLines(document: LyricDocument, replay: ReplayState): LyricLine[] {
  return deriveVisibleLines(document, replay)
}

/**
 * 组装导出文本：把回放里的行级 / 字级时间戳合并进可见行，再按统一精度序列化。
 *
 * 编辑（打轴 / 微调 / 拖动 / 偏移 / 字级）只写 `log` + `replay`，导出却读 `document`，
 * 二者的桥就落在这里：
 * - 行级：用 {@link getReplayedLineTimes} 重建 `timestamps`（回放为准）；
 * - 字级：以文档行的 `wordTimestamps` 为骨架（保留 `range` / `text`），
 *   按下标用 {@link getReplayedWordTime} 覆盖 `timeMs`；
 * - 未打轴的行保持空 `timestamps`，由序列化层原样写回 `raw`。
 *
 * App.tsx 与验收 harness 必须共用本函数，不得各自拼装序列化参数。
 *
 * @param document 当前文档（基线）
 * @param replay 回放结果
 * @param uniformPrecisionMs 导出行级 / 字级统一精度（毫秒），必填：`10` 两位、`1` 三位
 * @returns 完整 LRC 文本
 */
export function buildExportText(
  document: LyricDocument,
  replay: ReplayState,
  uniformPrecisionMs: 10 | 1,
): string {
  const lines = deriveVisibleLines(document, replay).map((line): LyricLine => {
    // 行级时间戳被清空（clear-timestamps）：行本身留下、字级切分也保留，
    // 但导出必须按"纯文本"写回 —— 否则 `line.timestamps` 里的基线旧值
    // （以及 `wordTimestamps` 的旧标签）会绕过回放复活。清成空数组后，
    // serialize 回退到 `line.raw ?? line.text`，正是"清空"想要的纯文本。
    if (replay.clearedLineLines.has(line.id)) {
      return { ...line, timestamps: [], wordTimestamps: [], raw: undefined }
    }
    const lineTimes = getReplayedLineTimes(replay, line.id)
    const timestamps: Timestamp[] =
      lineTimes.length > 0
        ? lineTimes.map(
            (timeMs, index): Timestamp => ({
              kind: 'line',
              timeMs,
              precisionMs: line.timestamps[index]?.precisionMs ?? uniformPrecisionMs,
              source: line.timestamps[index]?.source ?? 'manual',
            }),
          )
        : line.timestamps

    const wordTimestamps =
      line.wordTimestamps.length > 0
        ? (() => {
            // D4 链式向前继承：被清空的字（回放返回 null）沿用「前一个有效字」的时间；
            // 链头（首字即被清）落该行行级时间戳（行级也没有时 → 跳过该字标签，
            // 其文本仍由 serialize 的 range 切片输出，「省略条目」即等价于「只留文本」）。
            const mapped: typeof line.wordTimestamps = []
            let lastValid: number | null = lineTimes.length > 0 ? lineTimes[0] : null
            for (let index = 0; index < line.wordTimestamps.length; index += 1) {
              const word = line.wordTimestamps[index]
              const replayed = getReplayedWordTime(replay, line.id, index)
              if (replayed !== null) {
                lastValid = replayed
                mapped.push({ ...word, timeMs: replayed })
              } else if (lastValid !== null) {
                // 连续被清空的字继承同一个 lastValid，不清零
                mapped.push({ ...word, timeMs: lastValid })
              }
            }
            return mapped
          })()
        : line.wordTimestamps

    if (timestamps === line.timestamps && wordTimestamps === line.wordTimestamps) return line
    return { ...line, timestamps, wordTimestamps }
  })

  // 导出顺延：beforeLine 的锚点行可能已被删除（不在可见行集合里）。
  // 此时把该批空行顺延到文档顺序中向下的第一个可见行；无则并入 trailing。
  // core 的 serializeLrc 仍保留「锚点不存在即丢弃」的降级契约，清洗只在导出层做。
  const blankLines = document.format.blankLines
  let format = document.format
  if (blankLines?.beforeLine !== undefined) {
    const visibleIds = new Set(lines.map((line) => line.id))
    const normalizedBeforeLine: Record<string, string[]> = {}
    const orphanTrailing: string[] = []
    for (const [id, blanks] of Object.entries(blankLines.beforeLine)) {
      let targetId: string | undefined = visibleIds.has(id) ? id : undefined
      if (targetId === undefined) {
        const anchorIndex = document.lines.findIndex((line) => line.id === id)
        for (let index = anchorIndex + 1; anchorIndex >= 0 && index < document.lines.length; index += 1) {
          const candidate = document.lines[index]
          if (visibleIds.has(candidate.id)) {
            targetId = candidate.id
            break
          }
        }
      }
      if (targetId === undefined) orphanTrailing.push(...blanks)
      else (normalizedBeforeLine[targetId] ??= []).push(...blanks)
    }
    // 顺延落空（锚点在末尾）的空行排在真实 trailing 之前，保持源顺序。
    const normalizedTrailing = [...orphanTrailing, ...(blankLines.trailing ?? [])]
    format = {
      ...document.format,
      blankLines: {
        ...(blankLines.leading !== undefined ? { leading: blankLines.leading } : {}),
        ...(Object.keys(normalizedBeforeLine).length > 0 ? { beforeLine: normalizedBeforeLine } : {}),
        ...(normalizedTrailing.length > 0 ? { trailing: normalizedTrailing } : {}),
      },
    }
  }

  return serializeLrc({ ...document, format, lines }, { uniformPrecisionMs })
}

/**
 * 判定一行当前是否「可平移」。
 *
 * 可平移 = **行未被删（可见）** 且 **行已打轴（有行级时间戳）**。
 * 两个条件都显式写，不依赖「被删 ⇒ 无时间戳」这一回放层的隐式不变量：
 * - 可见：`replay.removedLineIds` 不含该行（回放层判定可见行的同一判据）；
 * - 已打轴：{@link getReplayedLineTimes} 非空。
 *
 * 拖动入口、微调入口（`nudgeSelection`）与 {@link EditorState.moveLinesByOffset}
 * 内层过滤三处共用本函数：入口层据此拒绝整组，内层作为数据安全的最后一道防线。
 * 命名强调「可平移」而非「已打轴」—— 它不止判时间，还判可见。
 *
 * @param replay 当前回放结果
 * @param id 行 ID
 * @returns 可平移为 `true`
 */
export function lineIsMovable(replay: ReplayState, id: string): boolean {
  const visible = !replay.removedLineIds.has(id)
  const timed = getReplayedLineTimes(replay, id).length > 0
  return visible && timed
}

/**
 * 读取当前页签下应展示的日志记录。
 *
 * 日志里**只有修改记录**，撤销与恢复不产生新条目，只是把记录的状态翻转，
 * 因此三个页签的差别只是"看哪些状态的记录"：
 * - 总：全部修改记录；被撤销的按 `archivedDisplay` 决定显示、收成细行还是隐藏；
 * - 修改：只看生效中的修改，已撤销的进"已归档"，不在这里出现；
 * - 已归档：只看被撤销的原始修改记录本身，可恢复。
 *
 * "报错 / 忽略"依赖尚未实现的校验层，返回空数组。
 *
 * @param log 操作日志
 * @param logView 日志面板视图状态
 * @returns 命中的日志记录
 */
export function selectVisibleEntries(log: OperationLog, logView: LogViewState): OperationLogEntry[] {
  switch (logView.tab) {
    case 'all': {
      const entries = filterEntries(log, logView.filter)
      return logView.archivedDisplay === 'hidden'
        ? entries.filter((entry) => entry.status === 'active')
        : entries
    }
    case 'edits':
      // 只看生效中的修改；已撤销的记录不显示在"修改"页签
      return filterEntries(log, { ...logView.filter, statuses: ['active'] })
    case 'archived':
      // 已归档 = 被撤销的原始修改记录
      return filterEntries(log, { ...logView.filter, statuses: ['undone'] })
    case 'issues':
    case 'ignored':
    default:
      return []
  }
}
