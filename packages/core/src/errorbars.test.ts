import { describe, expect, it } from 'vitest'
import { buildTransform } from './calibration.ts'
import { hasErrorBars, measureErrorBars, toErrorDataPoint } from './errorbars.ts'
import { seriesToTable, seriesToJson } from './export.ts'

/** 塗りつぶした位置の集合でインクを表す */
function ink() {
  const on = new Set<string>()
  const fill = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) on.add(`${x},${y}`)
  }
  return { isInk: (x: number, y: number) => on.has(`${x},${y}`), fill }
}

describe('measureErrorBars', () => {
  it('マーカーから上下に伸びる誤差棒の端を測る', () => {
    const { isInk, fill } = ink()
    fill(95, 95, 105, 105) // マーカー（半径 5）
    fill(100, 70, 100, 130) // 誤差棒 y = 70〜130
    fill(96, 70, 104, 70) // 端の横線（キャップ）
    fill(96, 130, 104, 130)
    const r = measureErrorBars(isInk, { x: 100, y: 100 }, { radius: 5 })
    expect(r).toMatchObject({ errTop: 70, errBottom: 130 })
    expect(r.errLeft).toBeUndefined()
  })

  it('マーカーだけ（誤差棒なし）なら何も付けない', () => {
    const { isInk, fill } = ink()
    fill(95, 95, 105, 105)
    expect(hasErrorBars(measureErrorBars(isInk, { x: 100, y: 100 }, { radius: 5, directions: 'both' }))).toBe(false)
  })

  it('横の誤差棒は指定したときだけ測る', () => {
    const { isInk, fill } = ink()
    fill(95, 95, 105, 105)
    fill(60, 100, 150, 100)
    expect(measureErrorBars(isInk, { x: 100, y: 100 }, { radius: 5 }).errLeft).toBeUndefined()
    expect(measureErrorBars(isInk, { x: 100, y: 100 }, { radius: 5, directions: 'x' })).toMatchObject({ errLeft: 60, errRight: 150 })
  })
})

describe('誤差棒の付いた散布図の判定', () => {
  it('縦に長い塊（マーカー＋誤差棒）が並んでいれば points', async () => {
    const { classifyMask } = await import('./extract.ts')
    const W = 300
    const H = 200
    const m = { width: W, height: H, data: new Uint8Array(W * H), count: 0 }
    const fill = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!m.data[y * W + x]++) m.count++
    }
    for (const [x, y, e] of [
      [40, 100, 30],
      [100, 80, 50],
      [160, 120, 15],
      [220, 60, 40],
    ]) {
      fill(x - 4, y - 4, x + 4, y + 4)
      fill(x, y - e, x, y + e)
      fill(x - 4, y - e, x + 4, y - e)
      fill(x - 4, y + e, x + 4, y + e)
    }
    expect(classifyMask(m)).toBe('points')
  })
})

describe('誤差のある点の書き出し', () => {
  // 画像の y = 0 が値 100、y = 200 が値 0（y は下向き）
  const t = buildTransform({
    x1: { pixel: { x: 0, y: 200 }, value: 0 },
    x2: { pixel: { x: 100, y: 200 }, value: 10 },
    y1: { pixel: { x: 0, y: 200 }, value: 0 },
    y2: { pixel: { x: 0, y: 0 }, value: 100 },
    logX: false,
    logY: false,
  })

  it('端の位置を値に変換し、低い側・高い側にする', () => {
    const d = toErrorDataPoint({ x: 50, y: 100, errTop: 80, errBottom: 130 }, t)
    expect(d.x).toBeCloseTo(5)
    expect(d.y).toBeCloseTo(50)
    expect(d.yLow).toBeCloseTo(35)
    expect(d.yHigh).toBeCloseTo(60)
  })

  it('CSV / JSON に y_low, y_high の列を足す（無い点は空欄）', () => {
    const pts = [toErrorDataPoint({ x: 50, y: 100, errTop: 80, errBottom: 130 }, t), t({ x: 60, y: 90 })]
    expect(seriesToTable([{ name: 'A', points: pts }], { delimiter: ',', layout: 'long' })).toBe('x,y,y_low,y_high\n5,50,35,60\n6,55,,\n')
    expect(JSON.parse(seriesToJson([{ name: 'A', points: pts }])).series[0].points[0]).toEqual({ x: 5, y: 50, yLow: 35, yHigh: 60 })
  })
})
