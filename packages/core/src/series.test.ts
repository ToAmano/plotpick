import { describe, expect, it } from 'vitest'
import { exportSeries, seriesToCsv, seriesToJson, seriesToTable } from './export.ts'
import {
  createSeries,
  relabelDefaultNames,
  removeSeries,
  renameSeries,
  updateSeriesPoints,
  type Series,
} from './series.ts'

describe('series', () => {
  it('名前と色が重ならない系列を作る', () => {
    const a = createSeries([])
    const b = createSeries([a])
    const c = createSeries([a, b])
    expect([a.name, b.name, c.name]).toEqual(['Series 1', 'Series 2', 'Series 3'])
    expect(new Set([a.color, b.color, c.color]).size).toBe(3)
    expect(new Set([a.id, b.id, c.id]).size).toBe(3)
  })

  it('削除で空いた番号と重ならない名前にする', () => {
    const a = createSeries([], '系列')
    const b = createSeries([a], '系列')
    const list = removeSeries([a, b], a.id) // 「系列 2」だけ残る
    expect(createSeries(list, '系列').name).toBe('系列 3')
  })

  it('言語を切り替えると、自動で付けた名前だけを付け替える', () => {
    const a = createSeries([])
    const b = { ...createSeries([a]), name: 'Control' }
    const c = createSeries([a, b])
    const ja = relabelDefaultNames([a, b, c], ['Series', '系列'], '系列')
    expect(ja.map((s) => s.name)).toEqual(['系列 1', 'Control', '系列 3'])
    // 変更がなければ同じ配列（取り消し履歴を積まない）
    expect(relabelDefaultNames(ja, ['Series', '系列'], '系列')).toBe(ja)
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

describe('書き出し形式', () => {
  const a = { name: 'A', points: [{ x: 0, y: 0 }, { x: 2, y: 4 }] }
  const b = { name: 'B, dashed', points: [{ x: 1, y: 10 }, { x: 2, y: 20 }] }

  it('TSV（縦長）', () => {
    expect(seriesToTable([a, b], { delimiter: '\t', layout: 'long' })).toBe(
      'series\tx\ty\nA\t0\t0\nA\t2\t4\nB, dashed\t1\t10\nB, dashed\t2\t20\n',
    )
  })

  it('横並び（x を揃える）: 補間なしは空欄、補間ありは範囲内だけ埋める', () => {
    expect(seriesToTable([a, b], { delimiter: ',', layout: 'wide' })).toBe('x,A,"B, dashed"\n0,0,\n1,,10\n2,4,20\n')
    expect(seriesToTable([a, b], { delimiter: ',', layout: 'wide', interpolate: true })).toBe(
      'x,A,"B, dashed"\n0,0,\n1,2,10\n2,4,20\n',
    )
  })

  it('JSON', () => {
    expect(JSON.parse(seriesToJson([a, { name: 'empty', points: [] }]))).toEqual({ series: [a] })
  })

  it('パネルがあれば panel の列を加える', () => {
    const pa = { ...a, panel: 'a' }
    const pb = { ...b, panel: 'b' }
    expect(seriesToTable([pa, pb], { delimiter: ',', layout: 'long' })).toBe(
      'panel,series,x,y\na,A,0,0\na,A,2,4\nb,"B, dashed",1,10\nb,"B, dashed",2,20\n',
    )
    expect(seriesToTable([pa, pb], { delimiter: ',', layout: 'wide' }).split('\n')[0]).toBe('x,a: A,"b: B, dashed"')
    expect(JSON.parse(seriesToJson([pa])).series[0].panel).toBe('a')
  })

  it('形式ごとの拡張子', () => {
    expect(exportSeries([a], 'tsv').extension).toBe('.tsv')
    expect(exportSeries([a], 'json').mime).toBe('application/json')
    expect(exportSeries([a], 'csv').text).toBe('x,y\n0,0\n2,4\n')
  })
})
