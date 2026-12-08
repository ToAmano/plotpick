/**
 * 形（お手本）によるマーカー検出（純粋関数のみ）
 *
 * 1 色の図では色で線とマーカーを区別できないため、
 * ユーザーがクリックしたマーカーをお手本（テンプレート）にして、画像全体から同じ形を探す。
 *
 * 一致度は「被覆率」で測る:
 *   score = (お手本のインク画素のうち、画像側もインクの割合)
 *         − SPILL × (お手本で空白の画素のうち、画像側にインクがある割合)
 * 同じ色の図では、線や別のマーカーが重なっても「インクが増える」だけで消えはしない。
 * そのため前者を主、後者（はみ出し）の減点を軽くすると、重なりに強くなる。
 *
 *   inkMap         : 背景色からの距離を 0〜1 の「インクの濃さ」にする（白背景・暗い背景どちらでも同じ扱い）
 *   estimateMarker : クリック位置からマーカーの中心と半径を推定する
 *   makeTemplate   : お手本を切り出す
 *   refineTemplate : 見つかった候補の間で共通する画素だけにお手本を絞る（貫通する線を取り除く）
 *   matchTemplate  : 画像全体の一致度マップを作る
 *   findPeaks      : 一致度マップからマーカー位置を取り出す
 */
import type { Pixel } from './calibration.ts'
import type { PixelBuffer, Rect, RGB } from './extract.ts'

export interface InkMap {
  width: number
  height: number
  data: Float32Array
}

/** 背景色との距離がこれ以上なら「インク 1.0」とみなす */
const INK_FULL = 160
/** これ以上を「インクあり」とする */
const INK_ON = 0.35
/** はみ出しの減点の重み */
const SPILL = 0.4

export function inkMap(img: PixelBuffer, bg: RGB): InkMap {
  const { width, height, data } = img
  const out = new Float32Array(width * height)
  for (let i = 0; i < out.length; i++) {
    const p = i * 4
    const d = Math.hypot(data[p] - bg.r, data[p + 1] - bg.g, data[p + 2] - bg.b)
    out[i] = Math.min(1, d / INK_FULL)
  }
  return { width, height, data: out }
}

function inkAt(ink: InkMap, x: number, y: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  if (xi < 0 || yi < 0 || xi >= ink.width || yi >= ink.height) return 0
  return ink.data[yi * ink.width + xi]
}

/**
 * クリック位置からマーカーの中心と半径を推定する。
 *
 * 候補の中心ごとに「距離 ρ の円周上で、正反対の 2 方向が両方ともインクである割合（被覆率）」を測り、
 * 被覆率が半分以上になる最も外側の ρ（= マーカーの縁）が最大になる点を中心とする。
 *
 * - ○ の輪: 正しい中心からは全方向で同じ距離に輪があるので、その距離で被覆率がそろう。
 *           中心がずれると輪までの距離が方向ごとにばらつき、被覆率がそろわない。
 * - 貫通する線・エラーバー: 2 方向にしかないので何本あっても半分に届かず、影響しない。
 * - 塗りつぶし（● ◆）: 縁 = 内接円の半径となり、図形の中心で最大になる。
 */
export function estimateMarker(ink: InkMap, click: Pixel): { center: Pixel; radius: number } {
  const ANGLES = 32
  const MAX_R = 30
  const STEP = 0.5
  const cos = Array.from({ length: ANGLES }, (_, k) => Math.cos((2 * Math.PI * k) / ANGLES))
  const sin = Array.from({ length: ANGLES }, (_, k) => Math.sin((2 * Math.PI * k) / ANGLES))

  /**
   * 縁の距離と、その付近の被覆率。
   * 「正反対の 2 方向が両方ともインク」の割合で数える。正しい中心からはマーカーが点対称に見えるが、
   * 中心がずれると重なった別マーカーや線の塊は片側にしか見えず、この割合が上がらない。
   */
  const half = ANGLES / 2
  const hits = new Uint8Array(ANGLES)
  const edgeAt = (cx: number, cy: number) => {
    let edge = 0
    let cov = 0
    for (let rho = STEP; rho <= MAX_R; rho += STEP) {
      for (let k = 0; k < ANGLES; k++) hits[k] = inkAt(ink, cx + cos[k] * rho, cy + sin[k] * rho) > INK_ON ? 1 : 0
      let n = 0
      for (let k = 0; k < half; k++) n += hits[k] & hits[k + half]
      if (n >= half / 2) {
        edge = rho
        cov = n / half
      }
    }
    return { edge, cov }
  }

  /** 全方向がインクで埋まった円の半径（塗りつぶしマーカーの内接円） */
  const solidAt = (cx: number, cy: number) => {
    let r = 0
    for (let rho = STEP; rho <= MAX_R; rho += STEP) {
      let n = 0
      for (let k = 0; k < ANGLES; k++) if (inkAt(ink, cx + cos[k] * rho, cy + sin[k] * rho) > INK_ON) n++
      if (n < ANGLES - 1) break
      r = rho
    }
    return r
  }

  const SEARCH = 4
  const bx = Math.floor(click.x)
  const by = Math.floor(click.y)

  // 塗りつぶし（● ◆ ■）なら、内接円が最大になる点が中心。
  // 重なった別マーカー（中抜きの ○ など）の方へは、その空白にぶつかるので引っ張られない。
  let solidBest = { x: bx + 0.5, y: by + 0.5 }
  let solidR = 0
  let solidScore = -Infinity
  for (let oy = -SEARCH; oy <= SEARCH; oy++) {
    for (let ox = -SEARCH; ox <= SEARCH; ox++) {
      const r = solidAt(bx + ox + 0.5, by + oy + 0.5)
      const score = r - 0.05 * Math.hypot(ox, oy)
      if (score > solidScore) {
        solidScore = score
        solidR = r
        solidBest = { x: bx + ox + 0.5, y: by + oy + 0.5 }
      }
    }
  }
  if (solidR >= 2.5) {
    // 半径は縁（対称な被覆が半分以上ある最も外側）。ただし内接円より小さくはしない
    return { center: solidBest, radius: Math.max(solidR, edgeAt(solidBest.x, solidBest.y).edge) + 0.5 }
  }

  // 中抜き（○ ◇ □）: 縁の被覆がそろう点が中心
  let best = { x: bx + 0.5, y: by + 0.5 }
  let bestEdge = 0
  let bestScore = -Infinity
  for (let oy = -SEARCH; oy <= SEARCH; oy++) {
    for (let ox = -SEARCH; ox <= SEARCH; ox++) {
      const cx = bx + ox + 0.5
      const cy = by + oy + 0.5
      const { edge, cov } = edgeAt(cx, cy)
      // 縁が外にあるほど、そこでの被覆率が高いほど良い。クリック位置から遠い候補は少し不利に
      const score = edge + cov - 0.15 * Math.hypot(ox, oy)
      if (score > bestScore) {
        bestScore = score
        bestEdge = edge
        best = { x: cx, y: cy }
      }
    }
  }
  return { center: best, radius: Math.max(2, bestEdge + 0.5) }
}

export interface Template {
  /** 中心からの最大距離（探索時の余白） */
  half: number
  radius: number
  /** インクがあるべき画素の相対位置 [dx0, dy0, dx1, dy1, ...] */
  on: Int16Array
  /** 空白であるべき画素の相対位置 */
  off: Int16Array
}

/**
 * お手本を切り出す。
 *
 * マーカーの縁のすぐ外側にもインクが続いている方向は「マーカーを貫通する線」とみなし、
 * その方向の画素は一致度の計算に使わない（どちらでもよい扱い）。
 * 線の角度は点ごとに違うので、お手本に含めると他のマーカーと一致しなくなるため。
 */
export function makeTemplate(ink: InkMap, center: Pixel, radius: number): Template {
  const R = radius + 0.5
  const half = Math.ceil(R)
  const cx = Math.floor(center.x)
  const cy = Math.floor(center.y)

  // 縁の外側 (R+1.5〜R+5) にインクがある方向を「線の方向」として記録
  const SECTORS = 64
  const lineDir = new Uint8Array(SECTORS)
  for (let k = 0; k < SECTORS; k++) {
    const a = (2 * Math.PI * k) / SECTORS
    for (let rho = R + 1.5; rho <= R + 5; rho += 1) {
      if (inkAt(ink, center.x + Math.cos(a) * rho, center.y + Math.sin(a) * rho) > INK_ON) {
        lineDir[k] = 1
        break
      }
    }
  }
  const isLineDir = (dx: number, dy: number) => {
    const a = Math.atan2(dy + 0.5 - (center.y - cy), dx + 0.5 - (center.x - cx))
    const k = Math.round((a / (2 * Math.PI)) * SECTORS + SECTORS) % SECTORS
    return lineDir[k] || lineDir[(k + 1) % SECTORS] || lineDir[(k + SECTORS - 1) % SECTORS]
  }
  // ほぼ全方向が「線」なら、それは線ではなく周りが混み合っているだけ。除外はしない
  const nLine = lineDir.reduce((a, b) => a + b, 0)
  const useLineMask = nLine < SECTORS * 0.5

  const on: number[] = []
  const off: number[] = []
  for (let dy = -half; dy <= half; dy++) {
    for (let dx = -half; dx <= half; dx++) {
      const d2 = dx * dx + dy * dy
      if (d2 > R * R) continue
      if (useLineMask && d2 > 2 && isLineDir(dx, dy)) continue
      const v = inkAt(ink, cx + dx, cy + dy)
      if (v > 0.5) on.push(dx, dy)
      else if (v < 0.15 && d2 <= (R - 1) * (R - 1)) off.push(dx, dy)
    }
  }
  return { half, radius, on: Int16Array.from(on), off: Int16Array.from(off) }
}

/**
 * 見つかった候補（お手本自身を含む）の間で共通する画素だけにお手本を絞る。
 * マーカー本体はどの候補でも同じ位置にあるが、貫通する線は候補ごとに角度・位置が違うので抜け落ちる。
 */
export function refineTemplate(ink: InkMap, tpl: Template, matches: Pixel[], keep = 0.6): Template {
  if (matches.length < 3) return tpl
  const vote = (offsets: Int16Array, wantInk: boolean) => {
    const out: number[] = []
    for (let k = 0; k < offsets.length; k += 2) {
      let n = 0
      for (const m of matches) {
        const v = inkAt(ink, Math.floor(m.x) + offsets[k], Math.floor(m.y) + offsets[k + 1]) > INK_ON
        if (v === wantInk) n++
      }
      if (n / matches.length >= keep) out.push(offsets[k], offsets[k + 1])
    }
    return Int16Array.from(out)
  }
  const on = vote(tpl.on, true)
  // 絞りすぎたら元のまま（形の情報が失われるため）
  if (on.length < tpl.on.length * 0.3) return tpl
  return { ...tpl, on, off: vote(tpl.off, false) }
}

export interface ScoreMap {
  width: number
  height: number
  /** 一致度。未計算の位置は -2 */
  data: Float32Array
}

const NOT_COMPUTED = -2

/**
 * お手本との一致度を画像全体で計算する。
 *
 * 高速化:
 * - インク画素数の積分画像で、お手本のインク量に届かない位置（背景など）は計算しない
 * - まず 2px おきに計算し、見込みのある位置の周りだけ 1px 単位で詰める
 */
export function matchTemplate(ink: InkMap, tpl: Template, region?: Rect, exclude: Rect[] = []): ScoreMap {
  const { width, height } = ink
  const W1 = width + 1
  const on = new Uint8Array(width * height)
  for (let i = 0; i < on.length; i++) on[i] = ink.data[i] > INK_ON ? 1 : 0
  const S = new Int32Array(W1 * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += on[y * width + x]
      S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + row
    }
  }

  const h = tpl.half
  const nOn = tpl.on.length / 2
  const nOff = tpl.off.length / 2
  const score = new Float32Array(width * height).fill(NOT_COMPUTED)

  const x0 = Math.max(h, Math.ceil(region?.x0 ?? 0))
  const y0 = Math.max(h, Math.ceil(region?.y0 ?? 0))
  const x1 = Math.min(width - 1 - h, Math.floor(region?.x1 ?? width - 1))
  const y1 = Math.min(height - 1 - h, Math.floor(region?.y1 ?? height - 1))
  const excluded = (x: number, y: number) =>
    exclude.some((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1)

  // ウィンドウ内のインク画素がお手本のインクの半分に満たなければ、一致しようがない
  const minInk = nOn * 0.5

  const evaluate = (x: number, y: number): number => {
    const i = y * width + x
    if (score[i] !== NOT_COMPUTED) return score[i]
    let s = -1
    const a = (y - h) * W1 + (x - h)
    const b = (y - h) * W1 + (x + h + 1)
    const c = (y + h + 1) * W1 + (x - h)
    const d = (y + h + 1) * W1 + (x + h + 1)
    if (nOn > 0 && S[d] - S[b] - S[c] + S[a] >= minInk && !excluded(x, y)) {
      let hit = 0
      for (let k = 0; k < tpl.on.length; k += 2) hit += on[(y + tpl.on[k + 1]) * width + x + tpl.on[k]]
      let spill = 0
      for (let k = 0; k < tpl.off.length; k += 2) spill += on[(y + tpl.off[k + 1]) * width + x + tpl.off[k]]
      s = hit / nOn - (nOff ? (SPILL * spill) / nOff : 0)
    }
    score[i] = s
    return s
  }

  const coarse: number[] = []
  for (let y = y0; y <= y1; y += 2) {
    for (let x = x0; x <= x1; x += 2) {
      if (evaluate(x, y) > 0.4) coarse.push(y * width + x)
    }
  }
  for (const i of coarse) {
    const cx = i % width
    const cy = (i - cx) / width
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx
        const y = cy + dy
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) evaluate(x, y)
      }
    }
  }
  return { width, height, data: score }
}

export interface Match extends Pixel {
  score: number
}

/**
 * 一致度がしきい値以上の極大点を取り出す。近すぎる候補は一致度の高い方だけ残す。
 * 一致度が同じ平坦な領域（線の上など）では、その重心を位置とする。
 * @returns x の昇順（座標はピクセル中心基準）
 */
export function findPeaks(map: ScoreMap, tpl: Template, threshold: number): Match[] {
  const { width, height, data } = map
  const cands: { x: number; y: number; s: number }[] = []
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      const s = data[i]
      if (s < threshold) continue
      let isMax = true
      for (let dy = -1; dy <= 1 && isMax; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx || dy) && data[i + dy * width + dx] > s) {
            isMax = false
            break
          }
        }
      }
      if (isMax) cands.push({ x, y, s })
    }
  }
  cands.sort((a, b) => b.s - a.s)

  const minDist = Math.max(3, tpl.radius)
  const kept: Match[] = []
  for (const c of cands) {
    if (kept.some((k) => Math.hypot(k.x - (c.x + 0.5), k.y - (c.y + 0.5)) < minDist)) continue
    // 頂上付近（一致度がほぼ同じ画素）の重心を位置とする
    let sx = 0
    let sy = 0
    let n = 0
    const R = 2
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const x = c.x + dx
        const y = c.y + dy
        if (x < 0 || y < 0 || x >= width || y >= height) continue
        if (data[y * width + x] >= c.s - 0.02) {
          sx += x
          sy += y
          n++
        }
      }
    }
    kept.push({ x: sx / n + 0.5, y: sy / n + 0.5, score: c.s })
  }
  return kept.sort((a, b) => a.x - b.x)
}

/**
 * お手本作成 → 1 回目の探索 → 共通画素で絞り込み、までをまとめて行う。
 * UI からはこれを呼ぶ。
 */
export function buildTemplate(
  ink: InkMap,
  click: Pixel,
  region?: Rect,
  exclude: Rect[] = [],
): { template: Template; center: Pixel } {
  const { center, radius } = estimateMarker(ink, click)
  const first = makeTemplate(ink, center, radius)
  const seeds = findPeaks(matchTemplate(ink, first, region, exclude), first, 0.7)
    .sort((a, b) => b.score - a.score)
    .slice(0, 20)
  return { template: refineTemplate(ink, first, seeds), center }
}
