import { describe, expect, it } from 'vitest'
import { detectAxes } from './axes.ts'
import type { InkMap } from './template.ts'

/** 白地の図を InkMap として直接描くための小道具 */
function canvas(width: number, height: number) {
  const ink: InkMap = { width, height, data: new Float32Array(width * height) }
  const fill = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = Math.max(0, y0); y <= Math.min(height - 1, y1); y++)
      for (let x = Math.max(0, x0); x <= Math.min(width - 1, x1); x++) ink.data[y * width + x] = 1
  }
  return { ink, fill }
}

interface PlotOptions {
  /** 枠（上・右の線）も描くか */
  frame?: boolean
  /** 目盛りの向き */
  inward?: boolean
  /** 主目盛りの間に描く補助目盛りの数 */
  minor?: number
  /** 目盛りの数値（ラベル）の代わりに小さな塊を描くか */
  labels?: boolean
}

/** 軸の線 2px、主目盛りの間隔 60px の図。原点 (60, 340)、右端 360、上端 40 */
function plot(opts: PlotOptions = {}) {
  const { frame = false, inward = false, minor = 0, labels = true } = opts
  const { ink, fill } = canvas(420, 400)
  const X0 = 60
  const X1 = 360
  const Y0 = 340
  const Y1 = 40
  fill(X0, Y0, X1, Y0 + 1) // X 軸
  fill(X0, Y1, X0 + 1, Y0 + 1) // Y 軸
  if (frame) {
    fill(X0, Y1, X1, Y1 + 1)
    fill(X1 - 1, Y1, X1, Y0 + 1)
  }
  const tick = (len: number, x: number | null, y: number | null) => {
    if (x !== null) {
      if (inward) fill(x, Y0 - len, x + 1, Y0 - 1)
      else fill(x, Y0 + 2, x + 1, Y0 + 1 + len)
    }
    if (y !== null) {
      if (inward) fill(X0 + 2, y, X0 + 1 + len, y + 1)
      else fill(X0 - len, y, X0 - 1, y + 1)
    }
  }
  for (let i = 0; i <= 5; i++) {
    const x = X0 + i * 60
    const y = Y0 - i * 60
    tick(8, x, y)
    if (labels) {
      fill(x - 6, Y0 + 16, x + 6, Y0 + 24) // X のラベル（目盛りの下）
      fill(X0 - 30, y - 4, X0 - 16, y + 4) // Y のラベル（目盛りの左）
    }
    for (let m = 1; m <= minor && i < 5; m++) {
      const d = Math.round((60 * m) / (minor + 1))
      tick(4, x + d, y - d)
    }
  }
  return { ink, fill, X0, X1, Y0, Y1 }
}

const near = (a: number, b: number, tol = 1.5) => Math.abs(a - b) <= tol

describe('detectAxes', () => {
  it('外向きの目盛りの軸から、両端の目盛りを校正点の候補にする', () => {
    const { ink } = plot()
    const r = detectAxes(ink)!
    expect(r).not.toBeNull()
    expect(r.x.ticks).toHaveLength(6)
    expect(r.y.ticks).toHaveLength(6)
    expect(near(r.points.x1.x, 60.5)).toBe(true)
    expect(near(r.points.x2.x, 360.5)).toBe(true)
    expect(near(r.points.y1.y, 340.5)).toBe(true)
    expect(near(r.points.y2.y, 40.5)).toBe(true)
    // 校正点は軸の線の上
    expect(near(r.points.x1.y, 340.5)).toBe(true)
    expect(near(r.points.y1.x, 60.5)).toBe(true)
  })

  it('内向きの目盛り・枠つき: 角の目盛り（軸の線に隠れる）も補う', () => {
    const { ink } = plot({ frame: true, inward: true })
    const r = detectAxes(ink)!
    expect(near(r.points.x1.x, 60.5)).toBe(true)
    expect(near(r.points.x2.x, 359.5)).toBe(true)
    expect(near(r.points.y1.y, 340.5)).toBe(true)
    expect(near(r.points.y2.y, 40.5)).toBe(true)
  })

  it('補助目盛り（短い目盛り）は候補にしない', () => {
    const { ink } = plot({ minor: 4 })
    const r = detectAxes(ink)!
    expect(r.x.ticks).toHaveLength(6)
    expect(r.x.ticks.every((x, i) => near(x, 60.5 + i * 60))).toBe(true)
  })

  it('軸に触れるデータの線やマーカーがあっても、等間隔の目盛りだけを拾う', () => {
    const { ink, fill } = plot()
    // 原点から右上へ伸びるデータの線
    for (let x = 62; x < 340; x++) {
      const y = Math.round(338 - (x - 62) * 0.9)
      fill(x, y, x + 1, y + 1)
    }
    // Y 軸に乗ったマーカー
    fill(54, 150, 66, 162)
    const r = detectAxes(ink)!
    expect(near(r.points.x1.x, 60.5)).toBe(true)
    expect(near(r.points.x2.x, 360.5)).toBe(true)
    expect(near(r.points.y1.y, 340.5)).toBe(true)
    expect(near(r.points.y2.y, 40.5)).toBe(true)
  })

  it('ラベルの付いた目盛りを優先する', () => {
    const { ink, fill } = plot({ labels: false })
    // 0, 120, 240 の位置（i = 0, 2, 4）にだけラベル
    for (const i of [0, 2, 4]) fill(60 + i * 60 - 6, 356, 60 + i * 60 + 6, 364)
    const r = detectAxes(ink)!
    expect(near(r.points.x1.x, 60.5)).toBe(true)
    expect(near(r.points.x2.x, 300.5)).toBe(true)
  })

  it('範囲を指定すると、その中のグラフ（パネル）の軸を検出する', () => {
    // 左右に 2 つのグラフを並べた図（右のグラフは 400px 右にずらす）
    const left = plot()
    const { ink, fill } = canvas(840, 400)
    for (let y = 0; y < 400; y++)
      for (let x = 0; x < 420; x++) {
        const v = left.ink.data[y * 420 + x]
        ink.data[y * 840 + x] = v
        ink.data[y * 840 + x + 420] = v
      }
    fill(0, 0, 0, 0)
    const r = detectAxes(ink, { x0: 420, y0: 0, x1: 839, y1: 399 })!
    expect(near(r.points.x1.x, 480.5)).toBe(true)
    expect(near(r.points.x2.x, 780.5)).toBe(true)
    expect(near(r.points.y2.y, 40.5)).toBe(true)
  })

  it('軸がなければ null', () => {
    const { ink, fill } = canvas(300, 200)
    fill(40, 40, 80, 80)
    for (let x = 0; x < 300; x++) fill(x, 100 + Math.round(30 * Math.sin(x / 20)), x, 101 + Math.round(30 * Math.sin(x / 20)))
    expect(detectAxes(ink)).toBeNull()
  })
})
