import { describe, expect, it } from 'vitest'
import { detectBars, looksLikeBars } from './bars.ts'
import { classifyMask, type Mask } from './extract.ts'

function mask(width: number, height: number) {
  const m: Mask = { width, height, data: new Uint8Array(width * height), count: 0 }
  const fill = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        if (!m.data[y * width + x]) m.count++
        m.data[y * width + x] = 1
      }
  }
  return { m, fill }
}

describe('detectBars', () => {
  it('縦棒: 基準線（y=200）から上へ伸びる棒の上端を値にする。基準線より下の棒は負', () => {
    const { m, fill } = mask(300, 300)
    fill(20, 120, 39, 199) // 高さ 80
    fill(60, 50, 79, 199) // 高さ 150
    fill(100, 200, 119, 239) // 基準線から下へ 40（負）
    const bars = detectBars(m)
    expect(bars).toHaveLength(3)
    expect(bars.map((b) => b.value)).toEqual([
      { x: 30, y: 120 },
      { x: 70, y: 50 },
      { x: 110, y: 240 },
    ])
    expect(bars.every((b) => b.base === 200)).toBe(true)
  })

  it('ヒストグラム（すき間なく並ぶ同じ色の棒）は高さの変わり目で分ける', () => {
    const { m, fill } = mask(200, 200)
    fill(10, 100, 29, 179)
    fill(30, 60, 49, 179)
    fill(50, 140, 69, 179)
    expect(detectBars(m).map((b) => [b.value.x, b.value.y])).toEqual([
      [20, 100],
      [40, 60],
      [60, 140],
    ])
  })

  it('横棒: 左の基準線から右へ伸びる棒の右端を値にする', () => {
    const { m, fill } = mask(300, 200)
    fill(50, 20, 149, 34)
    fill(50, 60, 249, 74)
    const bars = detectBars(m, { orientation: 'horizontal' })
    expect(bars.map((b) => b.value)).toEqual([
      { x: 150, y: 27.5 },
      { x: 250, y: 67.5 },
    ])
  })

  it('細い縦線（誤差棒など）は棒としない', () => {
    const { m, fill } = mask(100, 100)
    fill(20, 10, 21, 90)
    expect(detectBars(m)).toHaveLength(0)
  })
})

describe('棒グラフの判定', () => {
  it('棒グラフは bars、向きも判定する', () => {
    const v = mask(300, 300)
    v.fill(20, 120, 39, 199)
    v.fill(60, 50, 79, 199)
    v.fill(100, 150, 119, 199)
    expect(classifyMask(v.m)).toBe('bars')
    expect(looksLikeBars(v.m)).toBe('vertical')
    const h = mask(300, 200)
    h.fill(50, 20, 149, 34)
    h.fill(50, 60, 249, 74)
    expect(looksLikeBars(h.m)).toBe('horizontal')
  })

  it('同じ大きさの四角いマーカーが散らばっていれば points のまま', () => {
    const { m, fill } = mask(300, 300)
    for (const [x, y] of [
      [20, 40],
      [60, 120],
      [100, 80],
      [140, 200],
      [180, 150],
    ])
      fill(x, y, x + 7, y + 7)
    expect(classifyMask(m)).toBe('points')
  })
})
