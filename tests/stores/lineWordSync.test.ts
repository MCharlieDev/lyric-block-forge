/**
 * `resolveSyncedLineTime`：行级 = min(全部字级) 不变量的纯函数测试。
 *
 * 行级只被字级往前拉（变小），不会被字级往后推；没有字级时间时原样返回。
 */

import { describe, expect, test } from 'vitest'
import { resolveSyncedLineTime } from '@ui/stores/lineWordSync'

describe('resolveSyncedLineTime', () => {
  test('a. 行级为空、字级有值 → 取全部字级的最小值', () => {
    expect(resolveSyncedLineTime(null, [12000, 15000], [])).toBe(12000)
  })

  test('b. 行级早于所有字级 → 行级不变', () => {
    expect(resolveSyncedLineTime(10000, [10200, 11000], [])).toBe(10000)
  })

  test('c. 字级被改到早于行级 → 行级拉到该字级', () => {
    expect(
      resolveSyncedLineTime(10000, [10200, 11000], [{ wordIndex: 0, timeMs: 9500 }]),
    ).toBe(9500)
  })

  test('d. changes 下标越界 → 忽略该改写，不影响结果', () => {
    expect(
      resolveSyncedLineTime(10000, [10200, 11000], [
        { wordIndex: -1, timeMs: 1 },
        { wordIndex: 5, timeMs: 1 },
      ]),
    ).toBe(10000)
  })

  test('e. 一个字级时间都没有 → 原样返回行级', () => {
    expect(resolveSyncedLineTime(10000, [null, null], [])).toBe(10000)
    expect(resolveSyncedLineTime(null, [null], [])).toBeNull()
  })
})
