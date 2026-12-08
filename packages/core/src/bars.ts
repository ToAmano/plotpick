/**
 * 棒グラフの読み取り。純粋関数のみ。
 *
 * 色で抽出した画素（Mask）を列ごとに見て、上端・下端がそろった列をまとめて 1 本の棒とする。
 * 隣り合う棒が同じ色でくっついていても（ヒストグラム）、高さが変わるところで分けられる。
 * 多くの棒が共有している端を基準線（0 の位置）とみなし、基準線から離れた側の端を値として返す
 * （基準線より下に伸びる棒は負の値）。横棒は縦横を入れ替えて同じ処理をする。
 */
import type { Pixel } from './calibration.ts'
import type { Mask } from './extract.ts'

export type BarOrientation = 'vertical' | 'horizontal'

export interface Bar {
  /** 値の位置（縦棒なら棒の幅の中央・基準線から遠い側の端） */
  value: Pixel
  /** 基準線の位置（縦棒なら y、横棒なら x） */
  base: number
  /** 棒の外接矩形 */
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface BarOptions {
  orientation?: BarOrientation
  /** これより細い棒は無視（px）。誤差棒の縦線などを除く */
  minWidth?: number
  /** これより低い棒は無視（px） */
  minLength?: number
}

/** 端がそろっているとみなす差（px） */
const EDGE_TOL = 2

interface Column {
  /** 列（縦棒なら x） */
  at: number
  /** いちばん長い連なりの両端（縦棒なら上端・下端の y） */
  lo: number
  hi: number
}

interface Strip {
  from: number
  to: number
  lo: number
  hi: number
}

/** 縦向きに見た画素。horizontal なら転置して、横棒も縦棒と同じに扱う */
function view(mask: Mask, orientation: BarOrientation) {
  const { width, height, data } = mask
  return orientation === 'vertical'
    ? { w: width, h: height, at: (c: number, r: number) => data[r * width + c] === 1 }
    : { w: height, h: width, at: (c: number, r: number) => data[c * width + r] === 1 }
}

export function detectBars(mask: Mask, opts: BarOptions = {}): Bar[] {
  const orientation = opts.orientation ?? 'vertical'
  const minWidth = opts.minWidth ?? 3
  const minLength = opts.minLength ?? 4
  const v = view(mask, orientation)

  // 1. 列ごとに、いちばん長い連なり
  const cols: (Column | null)[] = []
  for (let c = 0; c < v.w; c++) {
    let best: Column | null = null
    let start = -1
    for (let r = 0; r <= v.h; r++) {
      const on = r < v.h && v.at(c, r)
      if (on && start < 0) start = r
      if (!on && start >= 0) {
        if (!best || r - 1 - start > best.hi - best.lo) best = { at: c, lo: start, hi: r - 1 }
        start = -1
      }
    }
    cols.push(best && best.hi - best.lo + 1 >= minLength ? best : null)
  }

  // 2. 上端・下端がそろって続く列をまとめる（どちらかの端が変わったら別の棒）
  const strips: Strip[] = []
  let cur: Strip | null = null
  for (const col of cols) {
    if (col && cur && Math.abs(col.lo - cur.lo) <= EDGE_TOL && Math.abs(col.hi - cur.hi) <= EDGE_TOL && col.at === cur.to + 1) {
      cur.to = col.at
      continue
    }
    if (cur) strips.push(cur)
    cur = col ? { from: col.at, to: col.at, lo: col.lo, hi: col.hi } : null
  }
  if (cur) strips.push(cur)
  const bars = strips.filter((s) => s.to - s.from + 1 >= minWidth)
  if (!bars.length) return []

  // 3. 基準線: いちばん多くの棒が共有している端（下端か上端）
  const base = commonEdge(bars)

  return bars.map((s) => {
    const mid = (s.from + s.to) / 2
    // 基準線が下端なら上端が値（正）、上端なら下端が値（負）
    const end = Math.abs(s.hi - base) <= EDGE_TOL ? s.lo : Math.abs(s.lo - base) <= EDGE_TOL ? s.hi + 1 : s.lo
    const baseAt = Math.abs(s.lo - base) <= EDGE_TOL ? s.lo : s.hi + 1
    return orientation === 'vertical'
      ? { value: { x: mid + 0.5, y: end }, base: baseAt, x0: s.from, y0: s.lo, x1: s.to, y1: s.hi }
      : // 横棒: 転置を戻す（列 = y、連なり = x）。基準線から遠い端 = 値
        {
          value: { x: end === s.lo ? s.lo : s.hi + 1, y: mid + 0.5 },
          base: baseAt,
          x0: s.lo,
          y0: s.from,
          x1: s.hi,
          y1: s.to,
        }
  })
}

/** 棒の端（下端 hi+1 と上端 lo）のうち、いちばん多くの棒が共有している位置 */
function commonEdge(bars: Strip[]): number {
  const candidates = bars.flatMap((b) => [b.hi + 1, b.lo])
  let best = candidates[0]
  let bestCount = 0
  for (const c of candidates) {
    const n = bars.filter((b) => Math.abs(b.hi + 1 - c) <= EDGE_TOL || Math.abs(b.lo - c) <= EDGE_TOL).length
    // 同数なら下（縦棒の下端）を優先
    if (n > bestCount || (n === bestCount && c > best)) {
      best = c
      bestCount = n
    }
  }
  return best
}

/**
 * 一致画素が棒グラフらしいか。棒が 2 本以上あり、一致画素の大半が棒に含まれ、
 * 多くの棒が基準線を共有し、棒の長さがそろっていない（同じ大きさの四角いマーカーと区別する）なら、その向き
 */
export function looksLikeBars(mask: Mask): BarOrientation | null {
  if (mask.count === 0) return null
  for (const orientation of ['vertical', 'horizontal'] as const) {
    const bars = detectBars(mask, { orientation, minWidth: 4, minLength: 6 })
    if (bars.length < 2) continue
    const covered = bars.reduce((n, b) => n + (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1), 0)
    if (covered < mask.count * 0.8) continue
    const base = bars[0].base
    const onBase = bars.filter((b) => Math.abs(b.base - base) <= EDGE_TOL).length
    if (onBase < bars.length * 0.7) continue
    const lengths = bars.map((b) => (orientation === 'vertical' ? b.y1 - b.y0 : b.x1 - b.x0))
    if (Math.max(...lengths) < Math.min(...lengths) * 1.2) continue
    return orientation
  }
  return null
}
