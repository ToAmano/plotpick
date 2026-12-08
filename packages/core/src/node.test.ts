import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { buildTransform, colorMask, detectAxes, inkMap, backgroundColor, toCsv, traceLine } from './index.ts'
import { decodeImage, loadImage } from './node.ts'

/**
 * 白地に黒い軸（目盛りとラベル付き）と、赤い直線 y = 0.5x を描いた PNG。
 * 原点 (60, 340)、x: 0〜5 が 60〜360px、y: 0〜5 が 340〜40px
 */
function chartPng(): Buffer {
  const W = 420
  const H = 400
  const png = new PNG({ width: W, height: H })
  png.data.fill(255)
  const fill = (x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = (y * W + x) * 4
        png.data[i] = rgb[0]
        png.data[i + 1] = rgb[1]
        png.data[i + 2] = rgb[2]
      }
  }
  const black: [number, number, number] = [0, 0, 0]
  fill(60, 340, 360, 341, black)
  fill(60, 40, 61, 341, black)
  for (let i = 0; i <= 5; i++) {
    const x = 60 + i * 60
    const y = 340 - i * 60
    fill(x, 342, x + 1, 349, black)
    fill(52, y, 59, y + 1, black)
    fill(x - 6, 356, x + 6, 364, black)
    fill(30, y - 4, 44, y + 4, black)
  }
  for (let x = 80; x <= 340; x++) {
    const y = Math.round(340.5 - (x - 60.5) * 0.5)
    fill(x, y - 1, x, y + 1, [220, 30, 30])
  }
  return PNG.sync.write(png)
}

describe('Node から使う', () => {
  it('PNG を読み、軸を検出して色で線を抽出し、CSV にする', async () => {
    const img = await loadImage(new Uint8Array(chartPng()))
    expect([img.width, img.height]).toEqual([420, 400])

    const axes = detectAxes(inkMap(img, backgroundColor(img)))
    expect(axes).not.toBeNull()
    const { x1, x2, y1, y2 } = axes!.points
    const transform = buildTransform({
      x1: { pixel: x1, value: 0 },
      x2: { pixel: x2, value: 5 },
      y1: { pixel: y1, value: 0 },
      y2: { pixel: y2, value: 5 },
      logX: false,
      logY: false,
    })

    const points = traceLine(colorMask(img, { r: 220, g: 30, b: 30 }, 40), 20).map(transform)
    expect(points.length).toBeGreaterThan(5)
    for (const p of points) expect(p.y).toBeCloseTo(p.x * 0.5, 1)

    const csv = toCsv(points)
    expect(csv.split('\n')[0]).toBe('x,y')
    expect(csv.trim().split('\n')).toHaveLength(points.length + 1)
  })

  it('PNG / JPEG 以外は読めない', () => {
    expect(() => decodeImage(new Uint8Array([1, 2, 3, 4]))).toThrow()
  })
})
