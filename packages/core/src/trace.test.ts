import { describe, expect, it } from 'vitest'
import type { Pixel } from './calibration.ts'
import type { PixelBuffer, RGB } from './extract.ts'
import { inkMap } from './template.ts'
import { resamplePath, traceFromSeed } from './trace.ts'

const DARK: RGB = { r: 47, g: 52, b: 63 }
const INK: RGB = { r: 217, g: 222, b: 232 }

function makeImage(w: number, h: number): PixelBuffer {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) data.set([DARK.r, DARK.g, DARK.b, 255], i * 4)
  return { width: w, height: h, data }
}
function setPx(img: PixelBuffer, x: number, y: number) {
  x = Math.floor(x)
  y = Math.floor(y)
  if (x >= 0 && y >= 0 && x < img.width && y < img.height) img.data.set([INK.r, INK.g, INK.b, 255], (y * img.width + x) * 4)
}
/** y = f(x) を太さ 2px で描く。dash を指定すると破線（[描く長さ, 空ける長さ]） */
function curve(img: PixelBuffer, f: (x: number) => number, x0: number, x1: number, dash?: [number, number]) {
  for (let x = x0; x <= x1; x += 0.25) {
    if (dash && (x - x0) % (dash[0] + dash[1]) >= dash[0]) continue
    const y = f(x)
    setPx(img, x, y)
    setPx(img, x, y + 1)
  }
}
function vline(img: PixelBuffer, x: number) {
  for (let y = 0; y < img.height; y++) {
    setPx(img, x, y)
    setPx(img, x + 1, y)
  }
}
function diamond(img: PixelBuffer, cx: number, cy: number, r: number) {
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) if (Math.abs(x + 0.5 - cx) + Math.abs(y + 0.5 - cy) <= r) setPx(img, x, y)
}

/** 経路の各点が y = f(x) から tol 以内にあるか */
const follows = (path: Pixel[], f: (x: number) => number, tol = 1.5) =>
  path.every((p) => Math.abs(p.y - (f(p.x) + 1)) <= tol)

const xRange = (path: Pixel[]) => [Math.min(...path.map((p) => p.x)), Math.max(...path.map((p) => p.x))]

describe('traceFromSeed', () => {
  it('曲線を端から端までたどる', () => {
    const img = makeImage(400, 200)
    const f = (x: number) => 150 - 100 * Math.sin((x / 400) * Math.PI)
    curve(img, f, 10, 390)
    const path = traceFromSeed(inkMap(img, DARK), { x: 200, y: f(200) })
    expect(follows(path, f)).toBe(true)
    const [lo, hi] = xRange(path)
    expect(lo).toBeLessThan(15)
    expect(hi).toBeGreaterThan(385)
  })

  it('交差する線に乗り移らない', () => {
    const img = makeImage(400, 200)
    const f = (x: number) => 50 + 0.25 * x
    curve(img, f, 10, 390)
    curve(img, (x) => 180 - 0.3 * x, 10, 390) // 交差
    vline(img, 200) // 縦線とも交差
    const path = traceFromSeed(inkMap(img, DARK), { x: 60, y: f(60) })
    expect(follows(path, f)).toBe(true)
    expect(xRange(path)[1]).toBeGreaterThan(385)
  })

  it('5px 隣を平行に走る破線と実線を別々にたどる', () => {
    const img = makeImage(400, 200)
    const solid = (x: number) => 60 + 0.2 * x
    const dashed = (x: number) => 66 + 0.2 * x
    curve(img, solid, 10, 390)
    curve(img, dashed, 10, 390, [8, 5])
    const ink = inkMap(img, DARK)

    const a = traceFromSeed(ink, { x: 200, y: solid(200) })
    expect(follows(a, solid)).toBe(true)
    expect(xRange(a)[1] - xRange(a)[0]).toBeGreaterThan(360)

    const b = traceFromSeed(ink, { x: 203, y: dashed(203) })
    expect(follows(b, dashed)).toBe(true)
    expect(xRange(b)[1] - xRange(b)[0]).toBeGreaterThan(340)
  })

  it('線から少しずれて描かれたマーカーを通り抜ける', () => {
    const img = makeImage(400, 200)
    const f = (x: number) => 100 + 0.1 * x
    curve(img, f, 10, 390)
    diamond(img, 200, f(200) + 4, 10) // 線の少し下にある ◆
    const path = traceFromSeed(inkMap(img, DARK), { x: 80, y: f(80) })
    expect(xRange(path)[1]).toBeGreaterThan(385)
    // マーカーの中では直進するので、線からほとんど離れない
    expect(follows(path, f, 2)).toBe(true)
  })

  it('拡大したスクリーンショットの太い線（太さ 4px・画素の段差 2px）を、マーカーを越えて端までたどる', () => {
    // 半分の大きさで太さ 2px の曲線とマーカーを描き、2 倍に拡大する（最近傍）
    const small = makeImage(200, 100)
    const g = (x: number) => 70 - 0.0025 * (x - 100) ** 2
    curve(small, g, 5, 195)
    for (const mx of [60, 140]) diamond(small, mx, Math.round(g(mx)) + 1, 4)
    const img = makeImage(400, 200)
    for (let y = 0; y < 200; y++)
      for (let x = 0; x < 400; x++) {
        const i = ((y >> 1) * 200 + (x >> 1)) * 4
        img.data.set(small.data.subarray(i, i + 4), (y * 400 + x) * 4)
      }
    const f = (x: number) => 2 * g(x / 2) + 1
    const path = traceFromSeed(inkMap(img, DARK), { x: 200, y: f(200) })
    // 画素の段差（2px）と線の太さの分だけずれる
    expect(path.every((p) => Math.abs(p.y - f(p.x)) <= 5)).toBe(true)
    const [lo, hi] = xRange(path)
    expect(lo).toBeLessThan(25)
    expect(hi).toBeGreaterThan(375)
  })

  it('線のない所をクリックしたら空', () => {
    const img = makeImage(100, 100)
    expect(traceFromSeed(inkMap(img, DARK), { x: 50, y: 50 })).toEqual([])
  })

  it('範囲の外へは出ない', () => {
    const img = makeImage(400, 100)
    const f = () => 50
    curve(img, f, 0, 399)
    const path = traceFromSeed(inkMap(img, DARK), { x: 200, y: 50 }, { region: { x0: 100, y0: 0, x1: 300, y1: 100 } })
    const [lo, hi] = xRange(path)
    expect(lo).toBeGreaterThanOrEqual(100)
    expect(hi).toBeLessThanOrEqual(300)
  })
})

describe('resamplePath', () => {
  it('弧の長さで等間隔にする（両端を含む）', () => {
    const path = Array.from({ length: 101 }, (_, i) => ({ x: i, y: 0 }))
    const r = resamplePath(path, 10)
    expect(r.map((p) => Math.round(p.x))).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
  })
})
