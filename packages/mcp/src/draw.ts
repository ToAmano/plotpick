/**
 * MCP の結果として返す確認用画像を描く（目盛りの番号、抽出した点、座標のグリッド）。
 * 依存を増やさないよう、図形と 3×5 の数字フォントを自前で描く。
 */
import { PNG } from 'pngjs'
import type { PixelBuffer } from '@plotpick/core'

export type Color = [number, number, number]

export class Canvas {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray

  constructor(img: PixelBuffer) {
    this.width = img.width
    this.height = img.height
    this.data = new Uint8ClampedArray(img.data)
  }

  /** 画像を薄くして、上に描く印を見やすくする */
  fade(amount = 0.35): this {
    for (let i = 0; i < this.data.length; i += 4) {
      for (let c = 0; c < 3; c++) this.data[i + c] = this.data[i + c] * (1 - amount) + 255 * amount
    }
    return this
  }

  set(x: number, y: number, c: Color, alpha = 1) {
    x = Math.round(x)
    y = Math.round(y)
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
    const i = (y * this.width + x) * 4
    for (let k = 0; k < 3; k++) this.data[i + k] = this.data[i + k] * (1 - alpha) + c[k] * alpha
    this.data[i + 3] = 255
  }

  rect(x0: number, y0: number, x1: number, y1: number, c: Color, alpha = 1) {
    for (let y = Math.round(y0); y <= Math.round(y1); y++) for (let x = Math.round(x0); x <= Math.round(x1); x++) this.set(x, y, c, alpha)
  }

  line(x0: number, y0: number, x1: number, y1: number, c: Color, width = 1, alpha = 1) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)))
    const h = (width - 1) / 2
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n
      const y = y0 + ((y1 - y0) * i) / n
      this.rect(x - h, y - h, x + h, y + h, c, alpha)
    }
  }

  /** 輪の円（太さ width） */
  ring(cx: number, cy: number, r: number, c: Color, width = 2) {
    for (let y = Math.floor(cy - r - width); y <= Math.ceil(cy + r + width); y++) {
      for (let x = Math.floor(cx - r - width); x <= Math.ceil(cx + r + width); x++) {
        const d = Math.hypot(x - cx, y - cy)
        if (Math.abs(d - r) <= width / 2) this.set(x, y, c)
      }
    }
  }

  dot(cx: number, cy: number, r: number, c: Color) {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if (Math.hypot(x - cx, y - cy) <= r) this.set(x, y, c)
  }

  /** 文字列を描く（背景の白い帯付き）。左上が (x, y) */
  text(x: number, y: number, s: string, c: Color, scale = 2) {
    const w = textWidth(s, scale)
    this.rect(x - 1, y - 1, x + w, y + 5 * scale, [255, 255, 255], 0.85)
    let cx = x
    for (const ch of s) {
      const glyph = FONT[ch]
      if (glyph) {
        for (let row = 0; row < 5; row++)
          for (let col = 0; col < 3; col++)
            if (glyph[row][col] === '#') this.rect(cx + col * scale, y + row * scale, cx + (col + 1) * scale - 1, y + (row + 1) * scale - 1, c)
      }
      cx += 4 * scale
    }
  }

  /** PNG にする。長辺が maxSide を超えるなら縮小する（返す画像のサイズを抑えるため） */
  toPng(maxSide = 1600): { png: Buffer; scale: number } {
    const k = Math.min(1, maxSide / Math.max(this.width, this.height))
    const w = Math.max(1, Math.round(this.width * k))
    const h = Math.max(1, Math.round(this.height * k))
    const out = new PNG({ width: w, height: h })
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // 縮小は面積平均（細い線が消えにくい）
        const sx0 = Math.floor(x / k)
        const sy0 = Math.floor(y / k)
        const sx1 = Math.max(sx0 + 1, Math.floor((x + 1) / k))
        const sy1 = Math.max(sy0 + 1, Math.floor((y + 1) / k))
        const acc = [0, 0, 0]
        let n = 0
        for (let sy = sy0; sy < Math.min(sy1, this.height); sy++)
          for (let sx = sx0; sx < Math.min(sx1, this.width); sx++) {
            const i = (sy * this.width + sx) * 4
            acc[0] += this.data[i]
            acc[1] += this.data[i + 1]
            acc[2] += this.data[i + 2]
            n++
          }
        const o = (y * w + x) * 4
        out.data[o] = acc[0] / n
        out.data[o + 1] = acc[1] / n
        out.data[o + 2] = acc[2] / n
        out.data[o + 3] = 255
      }
    }
    return { png: PNG.sync.write(out), scale: k }
  }
}

export const textWidth = (s: string, scale = 2) => s.length * 4 * scale - scale

/** 3×5 のビットマップフォント（数字と、座標の表示に使う記号だけ） */
const FONT: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '###', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '..#', '..#'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
  x: ['...', '#.#', '.#.', '#.#', '...'],
  y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
  '-': ['...', '...', '###', '...', '...'],
  '.': ['...', '...', '...', '...', '.#.'],
  ',': ['...', '...', '...', '.#.', '#..'],
  '=': ['...', '###', '...', '###', '...'],
  ' ': ['...', '...', '...', '...', '...'],
}

/** 系列ごとの色（Web アプリの SERIES_COLORS と同じ並び） */
export const PALETTE: Color[] = [
  [59, 130, 246],
  [239, 68, 68],
  [34, 197, 94],
  [168, 85, 247],
  [6, 182, 212],
  [236, 72, 153],
  [132, 204, 22],
  [161, 98, 7],
]
export const CALIB_COLOR: Color = [225, 29, 72]
export const TICK_COLOR: Color = [234, 88, 12]
