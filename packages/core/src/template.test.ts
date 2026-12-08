import { describe, expect, it } from 'vitest'
import type { PixelBuffer, RGB } from './extract.ts'
import { buildTemplate, estimateMarker, findPeaks, inkMap, matchTemplate } from './template.ts'

const DARK: RGB = { r: 47, g: 52, b: 63 }
const INK: RGB = { r: 217, g: 222, b: 232 }

function makeImage(w: number, h: number): PixelBuffer {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) data.set([DARK.r, DARK.g, DARK.b, 255], i * 4)
  return { width: w, height: h, data }
}
function setPx(img: PixelBuffer, x: number, y: number) {
  x = Math.round(x)
  y = Math.round(y)
  if (x >= 0 && y >= 0 && x < img.width && y < img.height) img.data.set([INK.r, INK.g, INK.b, 255], (y * img.width + x) * 4)
}
function ring(img: PixelBuffer, cx: number, cy: number, r: number) {
  for (let y = cy - r - 2; y <= cy + r + 2; y++)
    for (let x = cx - r - 2; x <= cx + r + 2; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      if (d <= r && d >= r - 2) setPx(img, x, y)
    }
}
function diamond(img: PixelBuffer, cx: number, cy: number, r: number) {
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) if (Math.abs(x + 0.5 - cx) + Math.abs(y + 0.5 - cy) <= r) setPx(img, x, y)
}
function disc(img: PixelBuffer, cx: number, cy: number, r: number) {
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) setPx(img, x, y)
}
/** 太さ 2px の線 */
function line(img: PixelBuffer, x0: number, y0: number, x1: number, y1: number) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2)
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n
    const y = y0 + ((y1 - y0) * i) / n
    setPx(img, x, y)
    setPx(img, x, y + 1)
  }
}

const near = (pts: { x: number; y: number }[], x: number, y: number, tol = 2) =>
  pts.some((p) => Math.hypot(p.x - x, p.y - y) <= tol)

describe('estimateMarker', () => {
  it('線が貫通した ○ でも中心と半径を求める', () => {
    const img = makeImage(80, 80)
    ring(img, 40, 40, 9)
    line(img, 0, 39, 80, 39)
    line(img, 0, 45, 80, 47)
    const ink = inkMap(img, DARK)
    const { center, radius } = estimateMarker(ink, { x: 42, y: 42 })
    expect(Math.abs(center.x - 40)).toBeLessThanOrEqual(1)
    expect(Math.abs(center.y - 40)).toBeLessThanOrEqual(1)
    expect(radius).toBeGreaterThan(7)
    expect(radius).toBeLessThan(12)
  })

  it('○ と重なった ◆ をクリックすると ◆ の中心を返す', () => {
    const img = makeImage(80, 80)
    diamond(img, 40, 44, 10)
    ring(img, 40, 37, 9)
    const ink = inkMap(img, DARK)
    const { center } = estimateMarker(ink, { x: 39, y: 45 })
    expect(Math.abs(center.x - 40)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(center.y - 44)).toBeLessThanOrEqual(1.5)
  })
})

describe('形によるマーカー検出', () => {
  /** 同じ色の ○ と ◆ が線の上に並ぶ図（3 枚目の参考画像を単純化したもの） */
  function mixedPlot() {
    const img = makeImage(400, 200)
    line(img, 0, 60, 400, 100)
    line(img, 0, 150, 400, 130)
    const circles = [
      [40, 64],
      [120, 72],
      [200, 80],
      [280, 88],
      [360, 96],
    ]
    const diamonds = [
      [80, 142],
      [160, 134],
      [240, 145],
      [320, 133],
    ]
    for (const [x, y] of circles) ring(img, x, y, 9)
    for (const [x, y] of diamonds) diamond(img, x, y, 10)
    return { img, circles, diamonds }
  }

  it('○ をお手本にすると ○ だけが見つかる', () => {
    const { img, circles } = mixedPlot()
    const ink = inkMap(img, DARK)
    const { template } = buildTemplate(ink, { x: 200, y: 80 })
    const peaks = findPeaks(matchTemplate(ink, template), template, 0.75)
    expect(peaks).toHaveLength(circles.length)
    for (const [x, y] of circles) expect(near(peaks, x, y)).toBe(true)
  })

  it('◆ をお手本にすると ◆ だけが見つかる', () => {
    const { img, diamonds } = mixedPlot()
    const ink = inkMap(img, DARK)
    const { template } = buildTemplate(ink, { x: 160, y: 134 })
    const peaks = findPeaks(matchTemplate(ink, template), template, 0.75)
    expect(peaks).toHaveLength(diamonds.length)
    for (const [x, y] of diamonds) expect(near(peaks, x, y)).toBe(true)
  })

  it('エラーバー付きの ● を見つける', () => {
    const img = makeImage(300, 100)
    const pts = [
      [50, 50],
      [150, 40],
      [250, 60],
    ]
    for (const [x, y] of pts) {
      disc(img, x, y, 8)
      for (let dy = -2; dy <= 2; dy++) line(img, x - 22, y + dy, x + 22, y + dy) // 太いエラーバー
    }
    const ink = inkMap(img, DARK)
    const { template } = buildTemplate(ink, { x: 150, y: 40 })
    const peaks = findPeaks(matchTemplate(ink, template), template, 0.8)
    expect(peaks).toHaveLength(3)
    for (const [x, y] of pts) expect(near(peaks, x, y)).toBe(true)
  })

  it('除外範囲の中は探さない', () => {
    const { img } = mixedPlot()
    const ink = inkMap(img, DARK)
    const { template } = buildTemplate(ink, { x: 200, y: 80 })
    const peaks = findPeaks(matchTemplate(ink, template, undefined, [{ x0: 0, y0: 0, x1: 150, y1: 200 }]), template, 0.75)
    expect(peaks.every((p) => p.x > 150)).toBe(true)
  })
})
