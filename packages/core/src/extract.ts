/**
 * 色指定による線の自動抽出（純粋関数のみ）
 *
 * 1. colorMask   : 指定色に近いピクセルを 1 とするマスクを作る
 * 2. traceLine   : 列ごとに一致ピクセルの塊（ラン）を探し、
 *                  直前の点に最も近いランの中心を線の位置とする。
 *                  step 列ごとに平均してノイズを抑えた点列を返す。
 */
import type { Pixel } from './calibration.ts'
import { looksLikeBars } from './bars.ts'

export interface RGB {
  r: number
  g: number
  b: number
}

/** ImageData 互換（テストやワーカーでも使えるよう最小限の型にする） */
export interface PixelBuffer {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface Mask {
  width: number
  height: number
  data: Uint8Array
  count: number
}

export function colorDistance(a: RGB, b: RGB): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b)
}

export function getPixel(img: PixelBuffer, x: number, y: number): RGB {
  const i = (y * img.width + x) * 4
  return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] }
}

function inAnyRect(x: number, y: number, rects: Rect[]): boolean {
  for (const r of rects) if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return true
  return false
}

/**
 * @param region  この矩形の内側だけを対象にする（省略時は画像全体）
 * @param exclude この矩形群の内側は対象外（凡例など）
 */
export function colorMask(
  img: PixelBuffer,
  target: RGB,
  tolerance: number,
  region?: Rect,
  exclude?: Rect[],
): Mask {
  const { width, height, data } = img
  const mask = new Uint8Array(width * height)
  const x0 = Math.max(0, Math.floor(region?.x0 ?? 0))
  const y0 = Math.max(0, Math.floor(region?.y0 ?? 0))
  const x1 = Math.min(width - 1, Math.ceil(region?.x1 ?? width - 1))
  const y1 = Math.min(height - 1, Math.ceil(region?.y1 ?? height - 1))
  const tol2 = tolerance * tolerance
  let count = 0

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * width + x
      const p = i * 4
      if (data[p + 3] < 128) continue // 透明ピクセルは無視
      if (exclude && inAnyRect(x, y, exclude)) continue
      const dr = data[p] - target.r
      const dg = data[p + 1] - target.g
      const db = data[p + 2] - target.b
      if (dr * dr + dg * dg + db * db <= tol2) {
        mask[i] = 1
        count++
      }
    }
  }
  return { width, height, data: mask, count }
}

interface Run {
  start: number
  end: number
}

function columnRuns(mask: Mask, x: number): Run[] {
  const runs: Run[] = []
  let start = -1
  for (let y = 0; y < mask.height; y++) {
    const on = mask.data[y * mask.width + x] === 1
    if (on && start < 0) start = y
    if (!on && start >= 0) {
      runs.push({ start, end: y - 1 })
      start = -1
    }
  }
  if (start >= 0) runs.push({ start, end: mask.height - 1 })
  return runs
}

/**
 * @param step 何ピクセル（列）ごとに 1 点を出力するか
 */
const MAX_JUMP = 8

export function traceLine(mask: Mask, step = 5): Pixel[] {
  const out: Pixel[] = []
  let prevY: number | null = null
  let bucket: Pixel[] = []
  let bucketStart = -1

  const flush = () => {
    if (!bucket.length) return
    const n = bucket.length
    out.push({
      x: bucket.reduce((s, p) => s + p.x, 0) / n,
      y: bucket.reduce((s, p) => s + p.y, 0) / n,
    })
    bucket = []
  }

  for (let x = 0; x < mask.width; x++) {
    const runs = columnRuns(mask, x)
    if (!runs.length) continue

    const center = (r: Run) => (r.start + r.end + 1) / 2
    let chosen: Run
    if (prevY === null) {
      // 最初の列は最も太いラン（凡例のかすれ等より本線を優先）
      chosen = runs.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a))
    } else {
      const py = prevY
      chosen = runs.reduce((a, b) => (Math.abs(center(b) - py) < Math.abs(center(a) - py) ? b : a))
    }
    const cy = center(chosen)
    // 大きく跳んだ（別の塊に移った）ら、そこで平均を区切る。
    // 離れた 2 か所を平均すると、何もない場所に架空の点ができてしまうため。
    const jumped = prevY !== null && Math.abs(cy - prevY) > MAX_JUMP
    prevY = cy

    if (bucketStart < 0 || x - bucketStart >= step || jumped) {
      flush()
      bucketStart = x
    }
    bucket.push({ x: x + 0.5, y: cy })
  }
  flush()
  return out
}

export interface Blob {
  /** 重心（ピクセル中心基準） */
  x: number
  y: number
  /** ピクセル数 */
  area: number
  /** 塊に属するピクセルのインデックス（y * width + x） */
  pixels: number[]
  /** 外接矩形 */
  bbox: Rect
}

/**
 * マスク上の連結成分（8 近傍）を列挙する。
 * 塗りつぶし（●）でも中抜き（○）でも重心がマーカー中心になる。
 */
export function findBlobs(mask: Mask): Blob[] {
  const { width, height, data } = mask
  const seen = new Uint8Array(width * height)
  const stack: number[] = []
  const blobs: Blob[] = []

  for (let start = 0; start < data.length; start++) {
    if (!data[start] || seen[start]) continue
    seen[start] = 1
    stack.push(start)
    const pixels: number[] = []
    let sx = 0
    let sy = 0
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    while (stack.length) {
      const i = stack.pop()!
      const x = i % width
      const y = (i - x) / width
      sx += x
      sy += y
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      pixels.push(i)
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          const j = ny * width + nx
          if (data[j] && !seen[j]) {
            seen[j] = 1
            stack.push(j)
          }
        }
      }
    }
    const area = pixels.length
    blobs.push({
      x: sx / area + 0.5,
      y: sy / area + 0.5,
      area,
      pixels,
      bbox: { x0: minX, y0: minY, x1: maxX + 1, y1: maxY + 1 },
    })
  }
  return blobs
}

/**
 * 重なって 1 つの塊になったマーカーを k 個に分ける（k-means）。
 * 初期中心は塊の主軸方向に均等に並べる（重なりはたいてい一方向に並ぶため）。
 */
export function splitBlob(blob: Blob, width: number, k: number): Pixel[] {
  const n = blob.pixels.length
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const idx = blob.pixels[i]
    xs[i] = (idx % width) + 0.5
    ys[i] = Math.floor(idx / width) + 0.5
  }
  // 主軸（共分散行列の最大固有ベクトル）
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - blob.x
    const dy = ys[i] - blob.y
    sxx += dx * dx
    syy += dy * dy
    sxy += dx * dy
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const ux = Math.cos(angle)
  const uy = Math.sin(angle)
  const order = [...Array(n).keys()].sort((a, b) => xs[a] * ux + ys[a] * uy - (xs[b] * ux + ys[b] * uy))

  let centers: Pixel[] = []
  for (let j = 0; j < k; j++) {
    const lo = Math.floor((j * n) / k)
    const hi = Math.floor(((j + 1) * n) / k)
    let cx = 0
    let cy = 0
    for (let t = lo; t < hi; t++) {
      cx += xs[order[t]]
      cy += ys[order[t]]
    }
    centers.push({ x: cx / (hi - lo), y: cy / (hi - lo) })
  }

  for (let iter = 0; iter < 20; iter++) {
    const sum = centers.map(() => ({ x: 0, y: 0, n: 0 }))
    for (let i = 0; i < n; i++) {
      let best = 0
      let bestD = Infinity
      for (let j = 0; j < k; j++) {
        const d = (xs[i] - centers[j].x) ** 2 + (ys[i] - centers[j].y) ** 2
        if (d < bestD) {
          bestD = d
          best = j
        }
      }
      sum[best].x += xs[i]
      sum[best].y += ys[i]
      sum[best].n++
    }
    const next = sum.map((s, j) => (s.n ? { x: s.x / s.n, y: s.y / s.n } : centers[j]))
    const moved = next.some((c, j) => Math.abs(c.x - centers[j].x) + Math.abs(c.y - centers[j].y) > 0.01)
    centers = next
    if (!moved) break
  }
  return centers
}

export interface DetectOptions {
  /** これより小さい塊はノイズ（アンチエイリアスのかけら等）として捨てる */
  minArea?: number
  /** 典型的な大きさの何倍以上の塊を「重なり」とみなして分割するか */
  splitRatio?: number
}

/**
 * 散布図のマーカーを検出する。
 * 典型的なマーカーの面積（中央値）を基準に、大きすぎる塊は重なりとみなして分割する。
 * @returns x の昇順に並べたマーカー中心
 */
export function detectMarkers(mask: Mask, opts: DetectOptions = {}): Pixel[] {
  const { minArea = 4, splitRatio = 1.4 } = opts
  const blobs = findBlobs(mask).filter((b) => b.area >= minArea)
  if (!blobs.length) return []

  const areas = blobs.map((b) => b.area).sort((a, b) => a - b)
  const typical = areas[Math.floor(areas.length / 2)]

  const out: Pixel[] = []
  for (const b of blobs) {
    const ratio = b.area / typical
    // 塊が 3 個以上あり典型サイズが定まるときだけ分割する（マーカー 1〜2 個の画像で誤分割しない）
    if (blobs.length >= 3 && typical >= 9 && ratio >= splitRatio) {
      out.push(...splitBlob(b, mask.width, Math.min(Math.round(ratio), 12)))
    } else {
      out.push({ x: b.x, y: b.y })
    }
  }
  return out.sort((a, b) => a.x - b.x)
}

export type MaskKind = 'line' | 'points' | 'bars'

/**
 * 一致ピクセルの形から、線グラフか散布図か棒グラフかを判定する。
 *
 * - 棒: 基準線を共有する長方形が並ぶ（bars.ts の looksLikeBars）
 * - 線: 横に長い塊がピクセルの大半を占める（破線も「横長の塊が並ぶ」ので線）
 * - 散布図: 縦横比の小さい（まとまった）塊が 3 個以上あり、それが大半を占める
 */
export function classifyMask(mask: Mask): MaskKind | null {
  const blobs = findBlobs(mask).filter((b) => b.area >= 4)
  if (!blobs.length) return null
  if (looksLikeBars(mask)) return 'bars'
  const total = blobs.reduce((s, b) => s + b.area, 0)

  const xs0 = Math.min(...blobs.map((b) => b.bbox.x0))
  const xs1 = Math.max(...blobs.map((b) => b.bbox.x1))
  const span = Math.max(1, xs1 - xs0)

  // 全体の 25% 以上の幅にわたる塊が大半を占めるなら線
  const wide = blobs.filter((b) => b.bbox.x1 - b.bbox.x0 > span * 0.25)
  if (wide.reduce((s, b) => s + b.area, 0) > total * 0.5) return 'line'

  // まとまった塊（縦横比 2.5 以下、全体幅の 8% 以下）。
  // 縦に長い細い塊は、誤差棒の付いたマーカーとして数える（破線の切れ端は横に長いので含まれない）
  const compact = blobs.filter((b) => {
    const w = b.bbox.x1 - b.bbox.x0
    const h = b.bbox.y1 - b.bbox.y0
    const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h))
    return w <= span * 0.08 && (aspect <= 2.5 || h > w)
  })
  if (compact.length >= 3 && compact.reduce((s, b) => s + b.area, 0) > total * 0.6) return 'points'
  return 'line'
}

/**
 * 指定色に対する許容差を自動で決める。
 *
 * 画像中の主要な色（ヒストグラムのピーク）のうち、指定色に最も近い「別の色」との
 * 距離の半分を許容差にする。暗い背景 + 淡い色（例: 淡い青と薄灰色）のように
 * 色同士が近い画像でも、別の要素を巻き込まない値になる。
 *
 * 指定色と背景色の中間色（アンチエイリアスのにじみ）は「別の色」とはみなさない。
 */
export function suggestTolerance(img: PixelBuffer, target: RGB, region?: Rect, exclude?: Rect[]): number {
  const BIN = 8
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>()
  const x0 = Math.max(0, Math.floor(region?.x0 ?? 0))
  const y0 = Math.max(0, Math.floor(region?.y0 ?? 0))
  const x1 = Math.min(img.width - 1, Math.ceil(region?.x1 ?? img.width - 1))
  const y1 = Math.min(img.height - 1, Math.ceil(region?.y1 ?? img.height - 1))
  let total = 0
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (exclude && inAnyRect(x, y, exclude)) continue
      const p = (y * img.width + x) * 4
      if (img.data[p + 3] < 128) continue
      const r = img.data[p]
      const g = img.data[p + 1]
      const b = img.data[p + 2]
      const key = ((r / BIN) | 0) * 1024 + ((g / BIN) | 0) * 32 + ((b / BIN) | 0)
      const e = bins.get(key)
      if (e) {
        e.n++
        e.r += r
        e.g += g
        e.b += b
      } else bins.set(key, { n: 1, r, g, b })
      total++
    }
  }
  if (!total) return 40

  const peaks = [...bins.values()]
    .filter((e) => e.n >= Math.max(15, total * 0.0003))
    .map((e) => ({ r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, n: e.n }))
  const bg = peaks.reduce((a, b) => (b.n > a.n ? b : a), peaks[0] ?? { ...target, n: 0 })

  let nearest = Infinity
  for (const c of peaks) {
    const d = colorDistance(c, target)
    if (d < 20) continue // 指定色そのもののクラスタ
    if (distanceToSegment(c, target, bg) < 10) continue // 指定色と背景のにじみ
    nearest = Math.min(nearest, d)
  }
  if (!Number.isFinite(nearest)) return 80
  return Math.round(Math.min(80, Math.max(12, nearest * 0.5)))
}

function distanceToSegment(p: RGB, a: RGB, b: RGB): number {
  const ab = { r: b.r - a.r, g: b.g - a.g, b: b.b - a.b }
  const len2 = ab.r ** 2 + ab.g ** 2 + ab.b ** 2
  if (len2 === 0) return colorDistance(p, a)
  const t = Math.max(0, Math.min(1, ((p.r - a.r) * ab.r + (p.g - a.g) * ab.g + (p.b - a.b) * ab.b) / len2))
  return colorDistance(p, { r: a.r + ab.r * t, g: a.g + ab.g * t, b: a.b + ab.b * t })
}

/**
 * クリック位置付近から線の色を拾う。
 * 細い線は正確にクリックしにくいので、半径 r 内で背景（四隅の平均色）から最も離れた色を選ぶ。
 */
export function sampleColor(img: PixelBuffer, at: Pixel, radius = 3): RGB {
  const bg = backgroundColor(img)
  const cx = Math.round(at.x)
  const cy = Math.round(at.y)
  let best = getPixel(img, clamp(cx, 0, img.width - 1), clamp(cy, 0, img.height - 1))
  let bestD = colorDistance(best, bg)
  for (let y = cy - radius; y <= cy + radius; y++) {
    for (let x = cx - radius; x <= cx + radius; x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue
      const c = getPixel(img, x, y)
      const d = colorDistance(c, bg)
      if (d > bestD) {
        best = c
        bestD = d
      }
    }
  }
  return best
}

export function backgroundColor(img: PixelBuffer): RGB {
  const corners = [
    getPixel(img, 0, 0),
    getPixel(img, img.width - 1, 0),
    getPixel(img, 0, img.height - 1),
    getPixel(img, img.width - 1, img.height - 1),
  ]
  return {
    r: corners.reduce((s, c) => s + c.r, 0) / 4,
    g: corners.reduce((s, c) => s + c.g, 0) / 4,
    b: corners.reduce((s, c) => s + c.b, 0) / 4,
  }
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v))
}

export function rgbToHex({ r, g, b }: RGB): string {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
}

export function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}
