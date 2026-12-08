import { describe, expect, it } from 'vitest'
import { commit, initHistory, undo } from './history.ts'

describe('history', () => {
  it('commit した順に undo で戻れる', () => {
    let h = initHistory<number[]>([])
    h = commit(h, [1])
    h = commit(h, [1, 2])
    h = commit(h, [2]) // 1 を削除
    expect(h.present).toEqual([2])
    h = undo(h)
    expect(h.present).toEqual([1, 2])
    h = undo(h)
    expect(h.present).toEqual([1])
  })

  it('同じ値の commit は履歴に積まない', () => {
    const h = initHistory([1])
    expect(commit(h, h.present)).toBe(h)
  })

  it('履歴がなければ undo しても変わらない', () => {
    const h = initHistory([1])
    expect(undo(h)).toBe(h)
  })

  it('履歴は 100 手まで', () => {
    let h = initHistory(0)
    for (let i = 1; i <= 150; i++) h = commit(h, i)
    expect(h.past).toHaveLength(100)
    expect(h.past[0]).toBe(50)
  })
})
