/**
 * 軸の自動検出。純粋関数のみ。
 *
 * 1. 細い水平線・垂直線（両側にインクがない長い線）を探し、左下の角で交わる組を X 軸・Y 軸とする
 * 2. 軸の線から垂直に短く伸びる線を目盛りとして拾い、長さで主目盛りを選ぶ
 * 3. 等間隔に並ぶ目盛りだけを残し（データの線などの誤検出を除く）、端の目盛りを校正点の候補にする
 *
 * 目盛りの数値（文字）は読まない。値は利用者（MCP 経由なら AI）が入力する。
 */
import type { Pixel } from './calibration.ts'
import type { Rect } from './extract.ts'
import type { InkMap } from './template.ts'

export interface DetectedAxis {
  /** 軸の線の位置（X 軸なら y 座標、Y 軸なら x 座標） */
  at: number
  /** 軸の線の範囲（X 軸なら x の範囲、Y 軸なら y の範囲） */
  from: number
  to: number
  /** 主目盛りの位置（X 軸なら x、Y 軸なら y）。小さい順 */
  ticks: number[]
}

export interface DetectedAxes {
  x: DetectedAxis
  y: DetectedAxis
  /** 校正点の候補（X1 < X2 は左→右、Y1 < Y2 は下→上） */
  points: { x1: Pixel; x2: Pixel; y1: Pixel; y2: Pixel }
}

/** 背景との差がこれ以上を「インクあり」とする（薄いグリッド線も線として拾えるよう、抽出用より低め） */
const INK_ON = 0.2
/** 線の「両側にインクがない」ことを確かめる距離 */
const SIDE = 6
/** 線の途切れをつなぐ長さ（目盛りやデータの線との交差で細い線の判定が切れる分） */
const BRIDGE = 6
/** 角とみなす距離 */
const CORNER = 10

interface Segment {
  /** 線の中心（水平線なら y、垂直線なら x） */
  at: number
  /** 線の太さ方向の両端（水平線なら上端・下端の行） */
  lo: number
  hi: number
  /** 線の長さ方向の範囲 */
  from: number
  to: number
}

/** 2 値化したインク。transpose すると縦横を入れ替えて同じ処理で垂直線を扱える */
interface Bits {
  w: number
  h: number
  get: (x: number, y: number) => boolean
}

function bitsOf(ink: InkMap, transpose: boolean): Bits {
  const { width, height, data } = ink
  const get = transpose
    ? (x: number, y: number) => x >= 0 && y >= 0 && x < height && y < width && data[x * width + y] >= INK_ON
    : (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && data[y * width + x] >= INK_ON
  return transpose ? { w: height, h: width, get } : { w: width, h: height, get }
}

/**
 * 細い水平線を探す。行ごとにインクの連なり（BRIDGE px までの途切れはつなぐ）を取り、
 * そのうち半分以上の画素で「上下 SIDE px のどちらかにインクがない」ものを線とみなす。
 * 線に乗ったマーカーや密な目盛りがあってもつながったまま扱え、塗りつぶし（上下ともインク）は除ける。
 * 隣り合う行の線は 1 本（太さのある線）にまとめる。
 */
function findLines(b: Bits, minLen: number): Segment[] {
  const runs: { y: number; from: number; to: number }[] = []
  for (let y = 0; y < b.h; y++) {
    let start = -1
    let last = -1
    let clean = 0
    for (let x = 0; x <= b.w; x++) {
      const on = x < b.w && b.get(x, y)
      if (on) {
        if (start < 0) {
          start = x
          clean = 0
        }
        last = x
        if (!b.get(x, y - SIDE) || !b.get(x, y + SIDE)) clean++
      } else if (start >= 0 && (x - last > BRIDGE || x === b.w)) {
        // 途切れが長い、または行の右端まで来たら、そこまでを 1 本として確定する
        const len = last - start + 1
        if (len >= minLen && clean >= len * 0.5) runs.push({ y, from: start, to: last })
        start = -1
      }
    }
  }
  // 隣接する行で、ほぼ同じ範囲にわたるものをまとめる（長さの違う線＝軸に接する棒の縁などは別の線にする）
  const segs: (Segment & { rows: number })[] = []
  for (const r of runs) {
    const s = segs.find(
      (s) => r.y - s.hi <= 1 && Math.min(s.to, r.to) - Math.max(s.from, r.from) > 0.5 * Math.max(s.to - s.from, r.to - r.from),
    )
    if (s) {
      if (r.y !== s.hi) s.rows++
      s.hi = r.y
      s.from = Math.min(s.from, r.from)
      s.to = Math.max(s.to, r.to)
    } else segs.push({ at: r.y, lo: r.y, hi: r.y, from: r.from, to: r.to, rows: 1 })
  }
  return segs.filter((s) => s.rows <= 8).map((s) => ({ ...s, at: (s.lo + s.hi) / 2 }))
}

/** 角の先へのはみ出し（外向きの目盛りや、それに続くラベルとつながった分）として許す長さ */
const OVERSHOOT = 45

/**
 * 左下の角で交わる水平線（X 軸）と垂直線（Y 軸）の組のうち、いちばん長いもの。
 * 線は角の先へ少しはみ出していてもよい（外向きの目盛りなど）。返す線は角で切りそろえる
 */
function pickAxes(hs: Segment[], vs: Segment[]): { h: Segment; v: Segment } | null {
  let best: { h: Segment; v: Segment; score: number } | null = null
  for (const h of hs) {
    for (const v of vs) {
      // v は転置済み: at = x、from..to = y の範囲
      const left = v.at - h.from // 角より左へのはみ出し
      const below = v.to - h.at // 角より下へのはみ出し
      if (left < -CORNER || left > OVERSHOOT || below < -CORNER || below > OVERSHOOT) continue
      const hc: Segment = { ...h, from: Math.max(h.from, v.lo) }
      const vc: Segment = { ...v, to: Math.min(v.to, h.hi) }
      const score = hc.to - hc.from + (vc.to - vc.from)
      if (!best || score > best.score) best = { h: hc, v: vc, score }
    }
  }
  return best
}

interface Tick {
  pos: number
  length: number
}

/**
 * 軸の線から垂直に伸びる短い線（目盛り）を拾う。内向き・外向き・両側のどれでもよい。
 * 両側に長く続くもの（交差する線・枠）や幅の広いもの（マーカー・文字）は除く。
 */
function findTicks(b: Bits, axis: Segment, maxLen: number): Tick[] {
  const lenAt = (x: number) => {
    let up = 0
    while (up < maxLen && b.get(x, axis.lo - 1 - up)) up++
    let down = 0
    while (down < maxLen && b.get(x, axis.hi + 1 + down)) down++
    // 片側が長く続く（グリッド線・パネルの塗り）なら、もう片側の短い部分だけを目盛りとみなす
    if (up >= maxLen && down >= maxLen) return 0
    if (up >= maxLen) return down
    if (down >= maxLen) return up
    return up + down
  }
  const ticks: Tick[] = []
  let start = -1
  let best = 0
  let sum = 0
  let weight = 0
  for (let x = Math.ceil(axis.from); x <= Math.floor(axis.to) + 1; x++) {
    const len = x <= axis.to ? lenAt(x) : 0
    if (len >= 2) {
      if (start < 0) {
        start = x
        best = 0
        sum = 0
        weight = 0
      }
      best = Math.max(best, len)
      sum += x * len
      weight += len
    } else if (start >= 0) {
      const width = x - start
      if (width <= 6) ticks.push({ pos: sum / weight, length: best })
      start = -1
    }
  }
  return ticks
}

/**
 * 目盛りの「ラベルがありそうか」: 軸の外側の近くに文字のインクがあるか。
 * outside = +1 なら線より後ろ（X 軸の下）、-1 なら線より手前（転置した Y 軸の左）を見る
 */
function hasLabel(b: Bits, axis: Segment, pos: number, gap: number, outside: 1 | -1): boolean {
  const reach = Math.max(12, Math.min(60, gap * 0.6))
  const half = Math.max(3, Math.min(gap * 0.3, 10))
  const at = (t: number, d: number) => b.get(t, outside > 0 ? axis.hi + d : axis.lo - d)
  let count = 0
  for (let t = Math.round(pos - half); t <= Math.round(pos + half); t++) {
    // 軸の線から続くインク（外向きの目盛り）は飛ばし、離れたところのインクだけを数える
    let d = 1
    while (d <= reach && at(t, d)) d++
    for (; d <= reach; d++) if (at(t, d)) count++
  }
  return count >= 4
}

/**
 * 主目盛りを選ぶ:
 *  1. 長い目盛り（主目盛り）だけにする（対数軸の補助目盛りなど短いものを除く）
 *  2. 等間隔に並ぶものだけ残す（データの線が軸に触れたところなどを除く）。
 *     間隔は「いちばん多くの目盛りが乗る間隔」を候補（目盛りどうしの距離）から選ぶ
 *  3. 残った目盛りに直線（位置 = a + 間隔 × 番号）を当てはめ、その位置を返す（1 つずつの誤差をならす）
 *  4. 軸の端がちょうど次の目盛りの位置なら、そこも目盛りとする（角の目盛りは軸の線に隠れて拾えない）
 */
function majorTicks(ticks: Tick[], axis: Segment): number[] {
  if (ticks.length < 2) return []
  const sorted = [...ticks].sort((a, b) => b.length - a.length)
  const longest = sorted[Math.min(ticks.length - 1, Math.floor(ticks.length * 0.1))].length
  const major = ticks.filter((t) => t.length >= longest * 0.75).map((t) => t.pos)
  if (major.length < 2) return []

  let best: { members: number[]; gap: number } | null = null
  for (let i = 0; i < major.length; i++) {
    for (let j = i + 1; j < major.length; j++) {
      const gap = major[j] - major[i]
      if (gap < 6) continue
      const members = gridMembers(major, major[i], gap)
      // 同じ数なら間隔が広い方（細かい間隔は本来の間隔の約数で、誤検出も拾いやすい）
      if (!best || members.length > best.members.length || (members.length === best.members.length && gap > best.gap)) {
        best = { members, gap }
      }
    }
  }
  if (!best || best.members.length < 2) return []

  // 最小二乗で a, gap を当てはめる
  const { members } = best
  const k = members.map((p) => Math.round((p - members[0]) / best.gap))
  const n = members.length
  const mk = k.reduce((s, v) => s + v, 0) / n
  const mp = members.reduce((s, v) => s + v, 0) / n
  let sxy = 0
  let sxx = 0
  for (let i = 0; i < n; i++) {
    sxy += (k[i] - mk) * (members[i] - mp)
    sxx += (k[i] - mk) ** 2
  }
  const gap = sxx > 0 ? sxy / sxx : best.gap
  const a = mp - gap * mk
  const out: number[] = []
  for (let i = k[0]; i <= k[n - 1]; i++) out.push(a + gap * i)
  // 軸の端（交わる線の中心）。角の目盛りはこの線に隠れて拾えないので、格子がちょうどここに来るなら目盛りとする
  const half = (axis.hi - axis.lo + 1) / 2
  const start = axis.from + half
  const end = axis.to - half
  const reach = Math.max(3, Math.min(gap * 0.05, 8))
  if (Math.abs(out[0] - gap - start) <= reach) out.unshift(start)
  else if (Math.abs(out[0] - start) <= 3) out[0] = start
  if (Math.abs(out[out.length - 1] + gap - end) <= reach) out.push(end)
  else if (Math.abs(out[out.length - 1] - end) <= 3) out[out.length - 1] = end
  return out
}

/** anchor から gap おきの格子に乗る目盛り。抜けが続く（2 目盛り分以上空く）ところで切り、いちばん長いひと続きを返す */
function gridMembers(major: number[], anchor: number, gap: number): number[] {
  const tol = Math.max(2, Math.min(gap * 0.05, 5))
  // 格子の 1 か所につき、いちばん近い目盛りを 1 つだけ採る
  const byK = new Map<number, { p: number; err: number }>()
  for (const p of major) {
    const k = Math.round((p - anchor) / gap)
    const err = Math.abs(p - anchor - k * gap)
    if (err > tol) continue
    const cur = byK.get(k)
    if (!cur || err < cur.err) byK.set(k, { p, err })
  }
  const on = [...byK.values()].map((v) => v.p).sort((a, b) => a - b)
  let best: number[] = []
  let cur: number[] = []
  for (const p of on) {
    if (cur.length && p - cur[cur.length - 1] > gap * 2.5) {
      if (cur.length > best.length) best = cur
      cur = []
    }
    cur.push(p)
  }
  return cur.length > best.length ? cur : best
}

/**
 * 軸の内側にある、軸と直交する長い線（パネルの区切り）の位置。
 * 区切りは軸と同じく目盛りを持つ（等間隔の目盛りが 3 つ以上）。目盛りのない長い線
 * （ゼロの線、棒の縁、データの線）は区切りとみなさない。
 * 3 本以上が等間隔に並ぶならグリッド線なので区切りとはみなさない
 */
function dividers(lines: Segment[], bits: Bits, axis: Segment, crossLen: number): number[] {
  const long = lines
    .filter((d) => d.at > axis.from + CORNER && d.at < axis.to - CORNER && d.to - d.from >= crossLen * 0.8)
    .sort((a, b) => a.at - b.at)
  if (long.length >= 3) {
    const diffs = long.slice(1).map((d, i) => d.at - long[i].at)
    if (Math.max(...diffs) < Math.min(...diffs) * 1.2) return []
  }
  const maxLen = Math.max(6, Math.min(40, Math.round(crossLen * 0.06)))
  return long.filter((d) => majorTicks(findTicks(bits, d, maxLen), d).length >= 3).map((d) => d.at)
}

/** 1 本の軸の主目盛り（from..to の範囲）。ラベルが付いていそうなものがあればそれを優先する */
function axisTicks(b: Bits, axis: Segment, crossLen: number, outside: 1 | -1): number[] {
  const maxLen = Math.max(6, Math.min(40, Math.round(crossLen * 0.06)))
  const major = majorTicks(findTicks(b, axis, maxLen), axis)
  if (major.length < 2) return major
  const gap = (major[major.length - 1] - major[0]) / (major.length - 1)
  const labeled = major.filter((p) => hasLabel(b, axis, p, gap, outside))
  return labeled.length >= 2 ? labeled : major
}

/**
 * 軸を検出する。region を指定すると、その範囲の中だけで探す（1 枚に複数のグラフが並んだ図のパネルごとの検出）
 */
export function detectAxes(ink: InkMap, region?: Rect): DetectedAxes | null {
  if (region) return detectInRegion(ink, region)
  const H = bitsOf(ink, false)
  // 転置: 画像の垂直線が水平線になる（x = 画像の y、y = 画像の x）
  const V = bitsOf(ink, true)
  const hs = findLines(H, Math.round(ink.width * 0.2))
  const vs = findLines(V, Math.round(ink.height * 0.2))
  const pair = pickAxes(hs, vs)
  if (!pair) return null
  const { h, v } = pair
  const width = h.to - h.from
  const height = v.to - v.from

  // パネルの区切りがあれば、原点側（X は左、Y は下）のパネルだけを使う
  const xDiv = dividers(vs, V, h, height)
  const yDiv = dividers(hs, H, v, width)
  const xRange = { ...h, to: xDiv[0] ?? h.to }
  const yRange = { ...v, from: yDiv[yDiv.length - 1] ?? v.from }

  // X 軸のラベルは下（線より後ろ）、Y 軸のラベルは左（転置すると線より手前）
  const xTicks = axisTicks(H, xRange, height, 1)
  const yTicks = axisTicks(V, yRange, width, -1)
  if (xTicks.length < 2 || yTicks.length < 2) return null
  return {
    x: { at: h.at, from: h.from, to: h.to, ticks: xTicks },
    y: { at: v.at, from: v.from, to: v.to, ticks: yTicks },
    points: {
      x1: { x: xTicks[0], y: h.at },
      x2: { x: xTicks[xTicks.length - 1], y: h.at },
      y1: { x: v.at, y: yTicks[yTicks.length - 1] },
      y2: { x: v.at, y: yTicks[0] },
    },
  }
}

/** 範囲を切り出して検出し、結果の座標を元の画像の座標に戻す */
function detectInRegion(ink: InkMap, region: Rect): DetectedAxes | null {
  const x0 = Math.max(0, Math.floor(Math.min(region.x0, region.x1)))
  const y0 = Math.max(0, Math.floor(Math.min(region.y0, region.y1)))
  const x1 = Math.min(ink.width, Math.ceil(Math.max(region.x0, region.x1)))
  const y1 = Math.min(ink.height, Math.ceil(Math.max(region.y0, region.y1)))
  const w = x1 - x0
  const h = y1 - y0
  if (w < 20 || h < 20) return null
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) data.set(ink.data.subarray((y + y0) * ink.width + x0, (y + y0) * ink.width + x1), y * w)
  const r = detectAxes({ width: w, height: h, data })
  if (!r) return null
  const px = (p: Pixel) => ({ x: p.x + x0, y: p.y + y0 })
  return {
    x: { at: r.x.at + y0, from: r.x.from + x0, to: r.x.to + x0, ticks: r.x.ticks.map((t) => t + x0) },
    y: { at: r.y.at + x0, from: r.y.from + y0, to: r.y.to + y0, ticks: r.y.ticks.map((t) => t + y0) },
    points: { x1: px(r.points.x1), x2: px(r.points.x2), y1: px(r.points.y1), y2: px(r.points.y2) },
  }
}
