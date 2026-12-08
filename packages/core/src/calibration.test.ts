import { describe, expect, it } from 'vitest'
import { buildTransform, CalibrationError, type Calibration } from './calibration.ts'

// 典型的なグラフ画像: 原点 (100, 400)、x: 0→10 が 100→500px、y: 0→100 が 400→100px
const linear: Calibration = {
  x1: { pixel: { x: 100, y: 400 }, value: 0 },
  x2: { pixel: { x: 500, y: 400 }, value: 10 },
  y1: { pixel: { x: 100, y: 400 }, value: 0 },
  y2: { pixel: { x: 100, y: 100 }, value: 100 },
  logX: false,
  logY: false,
}

describe('buildTransform', () => {
  it('線形軸でピクセルをデータ座標に変換する', () => {
    const t = buildTransform(linear)
    const p = t({ x: 300, y: 250 })
    expect(p.x).toBeCloseTo(5)
    expect(p.y).toBeCloseTo(50)
  })

  it('対数軸を扱える', () => {
    const t = buildTransform({
      ...linear,
      y1: { pixel: { x: 100, y: 400 }, value: 1 },
      y2: { pixel: { x: 100, y: 100 }, value: 1000 },
      logY: true,
    })
    expect(t({ x: 100, y: 300 }).y).toBeCloseTo(10)
    expect(t({ x: 100, y: 200 }).y).toBeCloseTo(100)
  })

  it('回転した画像でも正しく変換する', () => {
    const rot = (x: number, y: number) => {
      const a = (10 * Math.PI) / 180
      return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }
    }
    const t = buildTransform({
      x1: { pixel: rot(100, 400), value: 0 },
      x2: { pixel: rot(500, 400), value: 10 },
      y1: { pixel: rot(100, 400), value: 0 },
      y2: { pixel: rot(100, 100), value: 100 },
      logX: false,
      logY: false,
    })
    const p = t(rot(300, 250))
    expect(p.x).toBeCloseTo(5)
    expect(p.y).toBeCloseTo(50)
  })

  it('同じ値の X1/X2 はエラー', () => {
    expect(() =>
      buildTransform({ ...linear, x2: { ...linear.x2, value: 0 } }),
    ).toThrow(CalibrationError)
  })

  it('対数軸に 0 以下の値はエラー', () => {
    expect(() => buildTransform({ ...linear, logX: true })).toThrow(CalibrationError)
  })
})
