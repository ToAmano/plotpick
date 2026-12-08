/**
 * MCP ツールの中身。MCP の通信とは切り離した普通の関数にして、テストしやすくする。
 * 状態は持たない（校正などは毎回引数で受け取る）。画像だけはパスと更新時刻でキャッシュする。
 */
import { stat, writeFile, access } from 'node:fs/promises'
import path from 'node:path'
import {
  backgroundColor,
  buildTemplate,
  buildTransform,
  classifyMask,
  colorDistance,
  colorMask,
  detectAxes,
  detectBars,
  detectMarkers,
  type ErrorPixel,
  measureErrorBars,
  toErrorDataPoint,
  findPeaks,
  hexToRgb,
  inkMap,
  looksLikeBars,
  matchTemplate,
  resamplePath,
  rgbToHex,
  exportSeries,
  seriesToCsv,
  suggestTolerance,
  traceFromSeed,
  traceLine,
  type Calibration,
  type DataPoint,
  type ExportFormat,
  type DetectedAxes,
  type Pixel,
  type PixelBuffer,
  type Rect,
  type RGB,
} from '@plotpick/core'
import { loadImage } from '@plotpick/core/node'
import { CALIB_COLOR, Canvas, PALETTE, TICK_COLOR, textWidth } from './draw.ts'

// ---------- 画像の読み込み（キャッシュ付き） ----------

const cache = new Map<string, { mtime: number; img: PixelBuffer; axes?: DetectedAxes | null }>()

export async function readImage(file: string): Promise<{ img: PixelBuffer; key: string }> {
  const key = path.resolve(file)
  const { mtimeMs } = await stat(key)
  const hit = cache.get(key)
  if (hit && hit.mtime === mtimeMs) return { img: hit.img, key }
  const img = await loadImage(key)
  if (cache.size > 16) cache.clear()
  cache.set(key, { mtime: mtimeMs, img })
  return { img, key }
}

function axesOf(key: string, img: PixelBuffer): DetectedAxes | null {
  const c = cache.get(key)
  if (c && c.axes !== undefined) return c.axes
  const axes = detectAxes(inkMap(img, backgroundColor(img)))
  if (c) c.axes = axes
  return axes
}

// ---------- 入力の型（MCP のスキーマと対応） ----------

export interface CalibrationInput {
  x1: { pixel: Pixel; value: number }
  x2: { pixel: Pixel; value: number }
  y1: { pixel: Pixel; value: number }
  y2: { pixel: Pixel; value: number }
  log_x?: boolean
  log_y?: boolean
}

/** 対象範囲: 'axes' = 検出した軸の枠の内側（見つからなければ校正点の外接矩形）、'full' = 画像全体、または矩形 */
export type RegionInput = 'axes' | 'full' | Rect

export interface ExtractCommon {
  image: string
  calibration: CalibrationInput
  region?: RegionInput
  exclude?: Rect[]
}

export interface ExtractedPoint {
  /** データ座標 */
  x: number
  y: number
  /** 誤差棒を読んだとき: 下限・上限 */
  yLow?: number
  yHigh?: number
  xLow?: number
  xHigh?: number
  /** 画像上の位置（preview に渡すと確認できる） */
  px: number
  py: number
}

export interface ExtractResult {
  count: number
  points: ExtractedPoint[]
  csv: string
}

function toCalibration(c: CalibrationInput): Calibration {
  return { x1: c.x1, x2: c.x2, y1: c.y1, y2: c.y2, logX: !!c.log_x, logY: !!c.log_y }
}

function resolveRegion(key: string, img: PixelBuffer, region: RegionInput | undefined, c: CalibrationInput): Rect | undefined {
  if (region === 'full') return undefined
  if (region && typeof region === 'object') return region
  const axes = axesOf(key, img)
  const m = 2
  if (axes) {
    // 軸の線そのものは含めない（線の色が対象の色に近いと拾ってしまうため、少し内側にする）
    return { x0: axes.y.at + m, y0: axes.y.from - m, x1: axes.x.to + m, y1: axes.x.at - m }
  }
  const pts = [c.x1.pixel, c.x2.pixel, c.y1.pixel, c.y2.pixel]
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  return { x0: Math.min(...xs) - m, y0: Math.min(...ys) - m, x1: Math.max(...xs) + m, y1: Math.max(...ys) + m }
}

function finish(pixels: ErrorPixel[], c: CalibrationInput): ExtractResult {
  const t = buildTransform(toCalibration(c))
  const points = pixels.map((p) => {
    const d = toErrorDataPoint(p, t)
    const out: ExtractedPoint = { x: round(d.x), y: round(d.y), px: round1(p.x), py: round1(p.y) }
    for (const k of ['yLow', 'yHigh', 'xLow', 'xHigh'] as const) if (d[k] !== undefined) out[k] = round(d[k]!)
    return out
  })
  return { count: points.length, points, csv: seriesToCsv([{ name: 'data', points }]) }
}

const round = (v: number) => Number(v.toPrecision(6))
const round1 = (v: number) => Math.round(v * 10) / 10

// ---------- detect_axes ----------

export interface DetectAxesResult {
  width: number
  height: number
  found: boolean
  x_axis?: { y: number; from: number; to: number; ticks: { label: string; x: number }[] }
  y_axis?: { x: number; from: number; to: number; ticks: { label: string; y: number }[] }
  /** 校正点の候補（両端の目盛り）。value は画像の目盛りの数値を読んで埋める */
  suggested_calibration?: { x1: Pixel; x2: Pixel; y1: Pixel; y2: Pixel }
}

export async function detectAxesTool(image: string, region?: Rect): Promise<{ result: DetectAxesResult; png: Buffer }> {
  const { img, key } = await readImage(image)
  // 範囲の指定があれば、その中だけで探す（1 枚に複数のグラフが並んだ図）
  const axes = region ? detectAxes(inkMap(img, backgroundColor(img)), region) : axesOf(key, img)
  const canvas = new Canvas(img)
  if (!axes) return { result: { width: img.width, height: img.height, found: false }, png: canvas.toPng().png }

  canvas.fade(0.25)
  const s = Math.max(2, Math.round(Math.max(img.width, img.height) / 320))
  // 目盛りの印は小さく（目盛りの数値を隠さないように）、番号の文字は読める大きさに
  const ring = Math.max(4, s * 1.5)
  const xTicks = axes.x.ticks.map((x, i) => ({ label: `x${i}`, x: round1(x) }))
  const yTicks = axes.y.ticks.map((y, i) => ({ label: `y${i}`, y: round1(y) }))
  // 目盛りに番号を振る（ラベルの数字に重ならないよう、軸の内側に描く）
  for (const t of xTicks) {
    canvas.ring(t.x, axes.x.at, ring, TICK_COLOR, 2)
    canvas.text(t.x - textWidth(t.label, s) / 2, axes.x.at - 14 * s, t.label, TICK_COLOR, s)
  }
  for (const t of yTicks) {
    canvas.ring(axes.y.at, t.y, ring, TICK_COLOR, 2)
    canvas.text(axes.y.at + 7 * s, t.y - 2.5 * s, t.label, TICK_COLOR, s)
  }
  const p = axes.points
  return {
    result: {
      width: img.width,
      height: img.height,
      found: true,
      x_axis: { y: round1(axes.x.at), from: round1(axes.x.from), to: round1(axes.x.to), ticks: xTicks },
      y_axis: { x: round1(axes.y.at), from: round1(axes.y.from), to: round1(axes.y.to), ticks: yTicks },
      suggested_calibration: {
        x1: { x: round1(p.x1.x), y: round1(p.x1.y) },
        x2: { x: round1(p.x2.x), y: round1(p.x2.y) },
        y1: { x: round1(p.y1.x), y: round1(p.y1.y) },
        y2: { x: round1(p.y2.x), y: round1(p.y2.y) },
      },
    },
    png: canvas.toPng().png,
  }
}

// ---------- inspect_colors ----------

export interface ColorInfo {
  hex: string
  /** 対象範囲の画素に占める割合（%） */
  share: number
  /** その色の画素の例（find_markers / trace_line の起点に使える） */
  sample: Pixel
}

/** 画像の主な色（背景と、背景に近い色を除く）。系列の色を選ぶのに使う */
export async function inspectColorsTool(image: string, region: RegionInput = 'full'): Promise<{ background: string; colors: ColorInfo[] }> {
  const { img, key } = await readImage(image)
  const bg = backgroundColor(img)
  const rect =
    region === 'full' ? undefined : typeof region === 'object' ? region : (() => {
      const axes = axesOf(key, img)
      return axes ? { x0: axes.y.at + 3, y0: axes.y.from, x1: axes.x.to, y1: axes.x.at - 3 } : undefined
    })()
  const x0 = Math.max(0, Math.floor(rect?.x0 ?? 0))
  const y0 = Math.max(0, Math.floor(rect?.y0 ?? 0))
  const x1 = Math.min(img.width - 1, Math.ceil(rect?.x1 ?? img.width - 1))
  const y1 = Math.min(img.height - 1, Math.ceil(rect?.y1 ?? img.height - 1))

  // 各チャンネル 16 段階に量子化して数える
  const bins = new Map<number, { n: number; r: number; g: number; b: number; sample: Pixel }>()
  let total = 0
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * img.width + x) * 4
      const c = { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] }
      total++
      if (colorDistance(c, bg) < 40) continue
      const k = ((c.r >> 4) << 8) | ((c.g >> 4) << 4) | (c.b >> 4)
      const e = bins.get(k)
      if (e) {
        e.n++
        e.r += c.r
        e.g += c.g
        e.b += c.b
      } else bins.set(k, { n: 1, r: c.r, g: c.g, b: c.b, sample: { x, y } })
    }
  }
  // 近い色どうしをまとめ（アンチエイリアスの中間色を寄せる）、多い順に
  const merged: { n: number; color: RGB; sample: Pixel }[] = []
  for (const e of [...bins.values()].sort((a, b) => b.n - a.n)) {
    const color = { r: e.r / e.n, g: e.g / e.n, b: e.b / e.n }
    const near = merged.find((m) => colorDistance(m.color, color) < 48)
    if (near) near.n += e.n
    else merged.push({ n: e.n, color, sample: e.sample })
  }
  const colors = merged
    .filter((m) => m.n / total >= 0.0005)
    .slice(0, 12)
    .map((m) => ({ hex: rgbToHex(roundRgb(m.color)), share: round(Math.max(0.01, (m.n / total) * 100)), sample: m.sample }))
  return { background: rgbToHex(roundRgb(bg)), colors }
}

const roundRgb = (c: RGB): RGB => ({ r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b) })

// ---------- extract_by_color ----------

export interface ExtractByColorInput extends ExtractCommon {
  color: string
  kind?: 'auto' | 'line' | 'points' | 'bars'
  /** 棒グラフ: 縦棒 / 横棒（省略時は自動） */
  orientation?: 'vertical' | 'horizontal'
  tolerance?: number
  /** 線: 点の間隔（px） */
  step?: number
  /** 散布図: これより小さい塊は無視（px²） */
  min_area?: number
  /** 散布図: 誤差棒も読む（y = 縦、x = 横、both） */
  error_bars?: 'y' | 'x' | 'both'
}

/** マーカーごとに誤差棒を読む。radius 省略時は、中心を通るインクの短い方の向きから推定する */
function readErrorBars(pixels: Pixel[], isInk: (x: number, y: number) => boolean, dirs: 'y' | 'x' | 'both', radius?: number): ErrorPixel[] {
  const run = (p: Pixel, dx: number, dy: number) => {
    let n = 0
    while (n < 200 && isInk(Math.round(p.x) + dx * (n + 1), Math.round(p.y) + dy * (n + 1))) n++
    return n
  }
  return pixels.map((p) => {
    const r = radius ?? Math.min(run(p, 1, 0) + run(p, -1, 0), run(p, 0, 1) + run(p, 0, -1)) / 2 + 1
    return measureErrorBars(isInk, p, { radius: r, directions: dirs })
  })
}

export async function extractByColorTool(
  input: ExtractByColorInput,
): Promise<ExtractResult & { kind: 'line' | 'points' | 'bars'; tolerance: number; orientation?: 'vertical' | 'horizontal' }> {
  const { img, key } = await readImage(input.image)
  const region = resolveRegion(key, img, input.region, input.calibration)
  const target = hexToRgb(input.color)
  const tolerance = input.tolerance ?? suggestTolerance(img, target, region, input.exclude)
  const mask = colorMask(img, target, tolerance, region, input.exclude)
  const kind = input.kind && input.kind !== 'auto' ? input.kind : (classifyMask(mask) ?? 'line')
  if (kind === 'bars') {
    const orientation = input.orientation ?? looksLikeBars(mask) ?? 'vertical'
    const pixels = detectBars(mask, { orientation }).map((b) => b.value)
    return { kind, orientation, tolerance: Math.round(tolerance), ...finish(pixels, input.calibration) }
  }
  let pixels: ErrorPixel[] = kind === 'line' ? traceLine(mask, input.step ?? 8) : detectMarkers(mask, { minArea: input.min_area ?? 6 })
  if (kind === 'points' && input.error_bars) {
    const inMask = (x: number, y: number) => x >= 0 && y >= 0 && x < mask.width && y < mask.height && mask.data[y * mask.width + x] === 1
    pixels = readErrorBars(pixels, inMask, input.error_bars)
  }
  return { kind, tolerance: Math.round(tolerance), ...finish(pixels, input.calibration) }
}

// ---------- find_markers ----------

export interface FindMarkersInput extends ExtractCommon {
  /** お手本にするマーカーの位置（中心から数 px 以内） */
  sample: Pixel
  /** 一致度のしきい値（0.5〜0.98。高いほど厳しい） */
  threshold?: number
  /** 誤差棒も読む（y = 縦、x = 横、both） */
  error_bars?: 'y' | 'x' | 'both'
}

export async function findMarkersTool(input: FindMarkersInput): Promise<ExtractResult & { marker_radius: number; sample_center: Pixel }> {
  const { img, key } = await readImage(input.image)
  const region = resolveRegion(key, img, input.region, input.calibration)
  const ink = inkMap(img, backgroundColor(img))
  const { template, center } = buildTemplate(ink, input.sample, region, input.exclude ?? [])
  const matches = findPeaks(matchTemplate(ink, template, region, input.exclude ?? []), template, input.threshold ?? 0.8)
  let pixels: ErrorPixel[] = matches.map(({ x, y }) => ({ x, y })).sort((a, b) => a.x - b.x)
  if (input.error_bars) {
    const isInk = (x: number, y: number) => x >= 0 && y >= 0 && x < ink.width && y < ink.height && ink.data[y * ink.width + x] >= 0.35
    pixels = readErrorBars(pixels, isInk, input.error_bars, template.radius)
  }
  return {
    marker_radius: round1(template.radius),
    sample_center: { x: round1(center.x), y: round1(center.y) },
    ...finish(pixels, input.calibration),
  }
}

// ---------- trace_line ----------

export interface TraceLineInput extends ExtractCommon {
  /** 線の上の点（1 つ以上）。途中で止まったところの先にも置くと区間を足せる */
  seeds: Pixel[]
  /** 点の間隔（線に沿った長さ、px） */
  spacing?: number
}

export async function traceLineTool(input: TraceLineInput): Promise<ExtractResult & { segments: { from: Pixel; to: Pixel }[] }> {
  const { img, key } = await readImage(input.image)
  const region = resolveRegion(key, img, input.region, input.calibration)
  const ink = inkMap(img, backgroundColor(img))
  const paths = input.seeds
    .map((seed) => traceFromSeed(ink, seed, { region, exclude: input.exclude }))
    .filter((p) => p.length >= 2)
  const pixels = paths.flatMap((p) => resamplePath(p, input.spacing ?? 10)).sort((a, b) => a.x - b.x)
  const ends = (p: Pixel[]) => ({ from: { x: round1(p[0].x), y: round1(p[0].y) }, to: { x: round1(p[p.length - 1].x), y: round1(p[p.length - 1].y) } })
  return { segments: paths.map(ends), ...finish(pixels, input.calibration) }
}

// ---------- preview ----------

export interface PreviewInput {
  image: string
  /** 重ねて描く点（画像上の位置）。系列ごと */
  series?: { name?: string; points: Pixel[] }[]
  calibration?: CalibrationInput
  /** 座標のグリッド（この間隔の px ごとに線と数値）。0 で描かない */
  grid?: number
  /** この範囲だけを切り出して拡大表示する */
  crop?: Rect
}

export async function previewTool(input: PreviewInput): Promise<Buffer> {
  const { img } = await readImage(input.image)
  let canvas = new Canvas(img)
  let ox = 0
  let oy = 0
  if (input.crop) {
    const c = input.crop
    ox = Math.max(0, Math.floor(c.x0))
    oy = Math.max(0, Math.floor(c.y0))
    const w = Math.min(img.width, Math.ceil(c.x1)) - ox
    const h = Math.min(img.height, Math.ceil(c.y1)) - oy
    if (w <= 0 || h <= 0) throw new Error('crop が画像の外です')
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) data.set(img.data.subarray(((y + oy) * img.width + ox) * 4, ((y + oy) * img.width + ox + w) * 4), y * w * 4)
    canvas = new Canvas({ width: w, height: h, data })
  }
  canvas.fade(0.3)
  const s = Math.max(1, Math.round(Math.max(canvas.width, canvas.height) / 600))
  const grid = input.grid ?? 100
  if (grid > 0) {
    const gray: [number, number, number] = [120, 120, 120]
    for (let x = Math.ceil(ox / grid) * grid; x < ox + canvas.width; x += grid) {
      canvas.line(x - ox, 0, x - ox, canvas.height - 1, gray, 1, 0.35)
      canvas.text(x - ox + 2, 2, String(x), gray, s)
    }
    for (let y = Math.ceil(oy / grid) * grid; y < oy + canvas.height; y += grid) {
      canvas.line(0, y - oy, canvas.width - 1, y - oy, gray, 1, 0.35)
      canvas.text(2, y - oy + 2, String(y), gray, s)
    }
  }
  input.series?.forEach((ser, i) => {
    const c = PALETTE[i % PALETTE.length]
    for (const p of ser.points) canvas.ring(p.x - ox, p.y - oy, 3 * s + 1, c, Math.max(2, s))
  })
  if (input.calibration) {
    for (const k of ['x1', 'x2', 'y1', 'y2'] as const) {
      const p = input.calibration[k].pixel
      canvas.line(p.x - ox - 8 * s, p.y - oy, p.x - ox + 8 * s, p.y - oy, CALIB_COLOR, Math.max(2, s))
      canvas.line(p.x - ox, p.y - oy - 8 * s, p.x - ox, p.y - oy + 8 * s, CALIB_COLOR, Math.max(2, s))
    }
  }
  return canvas.toPng().png
}

// ---------- export_csv ----------

export interface ExportCsvInput {
  series: { name: string; points: DataPoint[] }[]
  /** csv（series,x,y）/ tsv / wide-csv（x と各系列を横に並べる）/ json */
  format?: ExportFormat
  /** wide-csv のとき、系列に無い x を直線で補間する */
  interpolate?: boolean
  /** 保存先。拡張子は形式に合わせる（.csv / .tsv / .json）。省略時は文字列だけを返す */
  path?: string
  overwrite?: boolean
}

export async function exportCsvTool(input: ExportCsvInput): Promise<{ csv: string; saved_to?: string }> {
  const { text: csv, extension } = exportSeries(input.series, input.format ?? 'csv', { interpolate: input.interpolate })
  if (!input.path) return { csv }
  const out = path.resolve(input.path)
  if (path.extname(out).toLowerCase() !== extension) throw new Error(`この形式の保存先は ${extension} のファイルにしてください`)
  if (!input.overwrite) {
    const exists = await access(out).then(
      () => true,
      () => false,
    )
    if (exists) throw new Error(`${out} はすでにあります。上書きするなら overwrite: true を指定してください`)
  }
  await writeFile(out, csv, 'utf8')
  return { csv, saved_to: out }
}
