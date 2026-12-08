import { describe, expect, it } from 'vitest'
import { seriesToCsv } from './export'
import { createSeries, removeSeries, renameSeries, updateSeriesPoints, type Series } from './series'

describe('series', () => {
  it('名前と色が重ならない系列を作る', () => {
    const a = createSeries([])
    const b = createSeries([a])
    const c = createSeries([a, b])
    expect([a.name, b.name, c.name]).toEqual(['系列 1', '系列 2', '系列 3'])
    expect(new Set([a.color, b.color, c.color]).size).toBe(3)
    expect(new Set([a.id, b.id, c.id]).size).toBe(3)
  })

  it('削除で空いた番号と重ならない名前にする', () => {
    const a = createSeries([])
    const b = createSeries([a])
    const list = removeSeries([a, b], a.id) // 「系列 2」だけ残る
    expect(createSeries(list).name).toBe('系列 3')
  })

  it('指定した系列の点だけを更新する', () => {
    const a = createSeries([])
    const b = createSeries([a])
    const list = updateSeriesPoints([a, b], b.id, (ps) => [...ps, { x: 1, y: 2 }])
    expect(list[0].points).toEqual([])
    expect(list[1].points).toEqual([{ x: 1, y: 2 }])
  })

  it('点が変わらなければ同じ配列を返す（取り消し履歴を積まない）', () => {
    const list = [createSeries([])]
    expect(updateSeriesPoints(list, list[0].id, (ps) => ps)).toBe(list)
  })

  it('最後の 1 つは削除せず空にする', () => {
    const a: Series = { ...createSeries([]), points: [{ x: 1, y: 1 }] }
    const list = removeSeries([a], a.id)
    expect(list).toHaveLength(1)
    expect(list[0].points).toEqual([])
  })

  it('名前を変える', () => {
    const a = createSeries([])
    expect(renameSeries([a], a.id, 'LA')[0].name).toBe('LA')
  })
})

describe('seriesToCsv', () => {
  it('系列が 1 つなら x,y の 2 列', () => {
    expect(seriesToCsv([{ name: 'A', points: [{ x: 1, y: 2 }] }])).toBe('x,y\n1,2\n')
  })

  it('複数系列なら series,x,y の縦長形式（空の系列は省く）', () => {
    const csv = seriesToCsv([
      { name: 'LA', points: [{ x: 0.1, y: 100 }] },
      { name: '空', points: [] },
      { name: 'TA, 実線', points: [{ x: 0.2, y: 50 }] },
    ])
    expect(csv).toBe('series,x,y\nLA,0.1,100\n"TA, 実線",0.2,50\n')
  })
})
