/**
 * `commitLineSelection` 的字下标集合归一化。
 *
 * 规格：
 * - 缺省 `wordIndices` = `[wordIndex]`（单字游标）；
 * - 越界 / 非整数 / 重复的下标被过滤、去重并升序；
 * - 传入集合不含 `wordIndex` 时自动插入，保证「非空集合必含游标」。
 */

import { describe, expect, test } from 'vitest'
import {
  createLyricDocument,
  type LyricDocument,
  type LyricLine,
  type Timestamp,
  type WordTimestamp,
} from '@core'
import { commitLineSelection, useEditorStore } from '@ui/stores/editorStore'

const LINE_ID = 'line_1'

/** 造一个行级时间戳。 */
function lineTime(timeMs: number): Timestamp {
  return { kind: 'line', timeMs, precisionMs: 1, source: 'manual' }
}

/** 造一个字级时间戳。 */
function word(text: string, start: number, end: number, timeMs: number): WordTimestamp {
  return { kind: 'word', timeMs, precisionMs: 1, source: 'manual', range: { start, end }, text }
}

/** 造一份四字行：「春夏秋冬」。 */
function makeDoc(): LyricDocument {
  const line: LyricLine = {
    id: LINE_ID,
    text: '春夏秋冬',
    timestamps: [lineTime(1000)],
    wordTimestamps: [
      word('春', 0, 1, 1000),
      word('夏', 1, 2, 1200),
      word('秋', 2, 3, 1400),
      word('冬', 3, 4, 1600),
    ],
    role: 'main',
    status: 'normal',
  }
  return createLyricDocument({ id: 'doc_1', lines: [line] })
}

/** 注入文档并返回当前状态（`commitLineSelection` 的第一个参数）。 */
function loadState() {
  useEditorStore.getState().importDocument(makeDoc(), 'test.lrc')
  return useEditorStore.getState()
}

describe('commitLineSelection · wordIndices 归一化', () => {
  test('a. 缺省 wordIndices：指定 wordIndex 时集合退化为单字，未指定时为空（非多选态）', () => {
    const state = loadState()

    const explicit = commitLineSelection(state, [LINE_ID], LINE_ID, LINE_ID, 2)
    expect(explicit.selection.wordIndices).toEqual([2])
    expect(explicit.wordCursor).toEqual({ lineId: LINE_ID, wordIndex: 2 })

    // 未给 wordIndex：游标仍落在首字，但集合为空 = 非多选态
    const implicit = commitLineSelection(state, [LINE_ID], LINE_ID, LINE_ID)
    expect(implicit.selection.wordIndices).toEqual([])
    expect(implicit.wordCursor).toEqual({ lineId: LINE_ID, wordIndex: 0 })
  })

  test('b. 越界 / 非整数 / 重复的下标被过滤、去重并升序', () => {
    const state = loadState()

    const result = commitLineSelection(
      state,
      [LINE_ID],
      LINE_ID,
      LINE_ID,
      2,
      [3, -1, 2, 2, 9, 1.5],
    )
    expect(result.selection.wordIndices).toEqual([2, 3])
    expect(result.wordCursor).toEqual({ lineId: LINE_ID, wordIndex: 2 })
  })

  test('c. 集合不含 wordIndex 时自动插入，保持升序', () => {
    const state = loadState()

    const result = commitLineSelection(state, [LINE_ID], LINE_ID, LINE_ID, 0, [2, 3])
    expect(result.selection.wordIndices).toEqual([0, 2, 3])
    expect(result.wordCursor).toEqual({ lineId: LINE_ID, wordIndex: 0 })
  })
})
