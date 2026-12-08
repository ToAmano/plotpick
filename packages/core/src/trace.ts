/**
 * 線のたどり（純粋関数のみ）
 *
 * 1 色の図では線もマーカーも同じ色なので、色で線を取り出せない。
 * そこで、ユーザーがクリックした点から線を左右にたどる。
 *
 * - 少しずつ前に進み、進んだ先で「線と直角な方向」にインクを探して、予測位置に最も近い所へ移る
 * - 交差点やマーカーの上（インクの幅が線の太さより大きい所）は、向きを保ったまま直進して通り抜ける
 * - 破線の途切れは、同じ向きのまま先まで探して飛び越える
 * - 横方向のずれを小さく制限し、すぐ隣を平行に走る別の線に飛び移らないようにする
 */
import type { Pixel } from './calibration.ts'
import type { Rect } from './extract.ts'
import type { InkMap } from './template.ts'

const INK_ON = 0.35
/** 交差点・マーカーの上を直進で通り抜けられる長さ（px） */
const MAX_COAST = 40
/** 向きを決めるのに使う直近の歩数 */
const HISTORY = 8
/** 曲がり具合の推定に使う区間の歩数 */
const CURVE_SPAN = 10

export interface TraceOptions {
  /** 1 歩の長さ（px） */
  step?: number
  /** 飛び越えられる途切れの長さ（px）。破線用 */
  maxGap?: number
  /** この範囲を出たら止まる */
  region?: Rect
  /** この範囲に入ったら止まる */
  exclude?: Rect[]
}

interface Run {
  /** 法線方向のずれ（px） */
  center: number
  width: number
}

function isInk(ink: InkMap, x: number, y: number): boolean {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  if (xi < 0 || yi < 0 || xi >= ink.width || yi >= ink.height) return false
  return ink.data[yi * ink.width + xi] > INK_ON
}

/** 点 p から法線 n 方向に ±w の範囲でインクの連なりを探す */
function runsAcross(ink: InkMap, p: Pixel, n: Pixel, w: number): Run[] {
  const runs: Run[] = []
  const STEP = 0.5
  let start: number | null = null
  for (let t = -w; t <= w + 1e-9; t += STEP) {
    const on = isInk(ink, p.x + n.x * t, p.y + n.y * t)
    if (on && start === null) start = t
    if (!on && start !== null) {
      // 各サンプルは幅 STEP の区間を代表するので、連なりは [start, t) とみなす
      runs.push({ center: (start + t) / 2, width: t - start })
      start = null
    }
  }
  if (start !== null) runs.push({ center: (start + w + STEP) / 2, width: w + STEP - start })
  return runs
}

/**
 * 点 p を通る線の向き（0〜π）。
 * 破線の 1 区間は短いので、隣の区間まで届く ±18px の範囲で測る
 */
function lineDirection(ink: InkMap, p: Pixel): Pixel {
  let best = 0
  let bestScore = -1
  for (let deg = 0; deg < 180; deg += 1.5) {
    const a = (deg * Math.PI) / 180
    const ux = Math.cos(a)
    const uy = Math.sin(a)
    let score = 0
    for (let s = -18; s <= 18; s++) if (isInk(ink, p.x + ux * s, p.y + uy * s)) score++
    if (score > bestScore) {
      bestScore = score
      best = a
    }
  }
  return { x: Math.cos(best), y: Math.sin(best) }
}

/**
 * 点列に直線を当てはめた向き（主成分）。prev と同じ側を向くようにそろえる。
 * 点が少なすぎるときは null
 */
function fitDirection(pts: Pixel[], prev: Pixel): Pixel | null {
  if (pts.length < 3) return null
  let mx = 0
  let my = 0
  for (const p of pts) {
    mx += p.x
    my += p.y
  }
  mx /= pts.length
  my /= pts.length
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (const p of pts) {
    sxx += (p.x - mx) ** 2
    syy += (p.y - my) ** 2
    sxy += (p.x - mx) * (p.y - my)
  }
  const a = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const v = { x: Math.cos(a), y: Math.sin(a) }
  return v.x * prev.x + v.y * prev.y >= 0 ? v : { x: -v.x, y: -v.y }
}

function rotate(v: Pixel, a: number): Pixel {
  if (a === 0) return v
  const c = Math.cos(a)
  const s = Math.sin(a)
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c }
}

const inRect = (p: Pixel, r: Rect) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1

/**
 * クリック位置から線を両方向にたどる。
 * @returns たどった経路（一方の端からもう一方の端まで）。線が見つからなければ空
 */
export function traceFromSeed(ink: InkMap, click: Pixel, opts: TraceOptions = {}): Pixel[] {
  const { step = 3, maxGap = 14, region, exclude = [] } = opts

  // クリック位置の近くのインクに寄せる
  let seed: Pixel | null = null
  for (let r = 0; r <= 6 && !seed; r++) {
    for (let dy = -r; dy <= r && !seed; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        if (isInk(ink, click.x + dx, click.y + dy)) {
          seed = { x: Math.floor(click.x + dx) + 0.5, y: Math.floor(click.y + dy) + 0.5 }
          break
        }
      }
    }
  }
  if (!seed) return []

  const dir = lineDirection(ink, seed)
  const normal = { x: -dir.y, y: dir.x }
  // 線の中心に合わせ、太さを測る
  const across = runsAcross(ink, seed, normal, 6)
  const own = across.reduce<Run | null>(
    (a, b) => (a === null || Math.abs(b.center) < Math.abs(a.center) ? b : a),
    null,
  )
  if (!own) return []
  seed = { x: seed.x + normal.x * own.center, y: seed.y + normal.y * own.center }
  const lineWidth = Math.min(6, Math.max(1, own.width))
  // 線の太さの 3 倍を超える幅は交差点・マーカーの塊とみなす
  // （くっついて走る平行線 2 本分程度は、線として扱う）
  const wideWidth = lineWidth * 3 + 2
  // これ以下の幅の帯は線そのもの（中心に寄せてよい）。それより太いのは交差点など
  const narrowWidth = lineWidth * 1.6 + 1
  /**
   * 1 歩あたりに許す横ずれの基本値。
   * 太い線（4px 以上。拡大したスクリーンショットなど）は画素の段差が大きい（2px 以上）ので、太さの半分まで許す。
   * 細い線（3px まで）は 1px のまま（すぐ隣を平行に走る線に移らないように）
   */
  const baseOff = lineWidth >= 4 ? lineWidth * 0.5 : 1.0

  const allowed = (p: Pixel) =>
    p.x >= 0 && p.y >= 0 && p.x < ink.width && p.y < ink.height &&
    (!region || inRect(p, region)) && !exclude.some((r) => inRect(p, r))

  const walk = (sign: 1 | -1): Pixel[] => {
    const out: Pixel[] = []
    let p = seed!
    let d = { x: dir.x * sign, y: dir.y * sign }
    /** 交差点・マーカーの塊の中を直進している歩数（0 = 線の上） */
    let coasting = 0
    /** 塊の中で、予測位置の近くに細い線が続けて見つかった回数 */
    let exitVotes = 0
    /** 太い帯（交差点・くっついた平行線）の上を予測だけで進んでいる歩数 */
    let occludedRun = 0
    /** 1 歩あたりの向きの変化（ラジアン）。塊の中ではこの曲がり具合を保って進む */
    let turn = 0
    const maxK = 1 + Math.ceil(maxGap / step)
    for (let i = 0; i < 5000; i++) {
      const n = { x: -d.y, y: d.x }
      let next: Pixel | null = null
      let coast = false
      let occluded = false
      for (let k = 1; k <= maxK && !next; k++) {
        // 曲がり具合を保った円弧に沿って k 歩先を予測する（弦の向き = 半分だけ曲げた向き）
        const dk = rotate(d, (turn * k) / 2)
        const q = { x: p.x + dk.x * step * k, y: p.y + dk.y * step * k }
        if (!allowed(q)) break
        // 1 歩あたりの横ずれは小さく。グラフの線はなめらかなので、
        // 曲がりには追従しつつ、隣の平行線やマーカーの輪（急カーブ）には移らない。
        // 遠くを探すとき（破線の途切れ）は向きの誤差の分だけ少し広げる
        // 塊の中を直進した距離が長いほど、曲がりの分だけ出口がずれるので広げる
        // 出だしの数歩は向きがまだ不確かなので少し広げる
        // 太い線（拡大したスクリーンショットなど）は画素の段差も大きいので、線の太さに応じて許す
        const maxOff = baseOff + 0.2 * (k - 1) + 0.15 * coasting + (out.length < 3 ? 0.5 : 0)
        // 幅を正しく測れるよう広めに調べ、候補は許容幅（maxOff）の中だけから選ぶ
        const runs = runsAcross(ink, q, n, maxOff + wideWidth)
        // 線: 線の太さ程度の帯で、中心が予測位置の近く
        const run = runs
          .filter((r) => r.width <= narrowWidth && Math.abs(r.center) <= maxOff)
          .reduce<Run | null>((a, b) => (a === null || Math.abs(b.center) < Math.abs(a.center) ? b : a), null)
        const narrow = run !== null
        // 予測位置を覆う太い帯（マーカーは線から少しずれて描かれることが多いので、中心では判定しない）
        const cover = runs.find((r) => r.width > narrowWidth && Math.abs(r.center) <= r.width / 2 + maxOff)

        if (coasting > 0) {
          // 塊の中: 向きと位置を固定して直進する。
          // 細い線が 2 歩続けて予測位置に見つかったら塊を抜けたとみなす
          // （1 歩だけの細い部分は塊の縁のことがあり、そこに寄せると位置がずれるため）
          if (k > 1) break
          exitVotes = narrow ? exitVotes + 1 : 0
          if (exitVotes >= 2) {
            next = { x: q.x + n.x * run!.center, y: q.y + n.y * run!.center }
          } else {
            next = q
            coast = true
          }
        } else if (run) {
          next = { x: q.x + n.x * run.center, y: q.y + n.y * run.center }
        } else if (cover) {
          // 太い帯の上: 中心は別の線やマーカーに引っ張られているので寄せず、予測どおりに進む
          next = q
          if (cover.width > wideWidth) {
            // マーカーの塊に入った
            coast = true
            exitVotes = 0
          } else {
            // 交差点・くっついた平行線: 自分の線は帯の片側の縁にあるはずなので、
            // 両端から線の太さの半分だけ内側のうち、予測に近い方に寄せる
            const lo = cover.center - cover.width / 2 + lineWidth / 2
            const hi = cover.center + cover.width / 2 - lineWidth / 2
            const c = Math.abs(lo) < Math.abs(hi) ? lo : hi
            if (Math.abs(c) <= maxOff) next = { x: q.x + n.x * c, y: q.y + n.y * c }
            else occluded = true
          }
        }
      }
      if (!next) break
      coasting = coast ? coasting + 1 : 0
      // 交差点・くっついた平行線の上を予測だけで進み続けたら止める
      occludedRun = occluded ? occludedRun + 1 : 0
      if (occludedRun * step > MAX_COAST) break
      // 重なった塊（マーカー 2〜3 個分）を超えて直進し続けても線が出てこなければ、線は終わっている
      if (coasting * step > MAX_COAST) break
      p = next
      out.push(p)
      if (!coast) {
        // 曲がり具合: 直近 2 区間の弦の向きの差 / 区間の歩数。
        // 短い区間だと画素のガタつきに埋もれるので、点がたまるまでは使える範囲で、最大 CURVE_SPAN 歩（1 歩あたり最大 4°）
        const span = Math.min(CURVE_SPAN, Math.floor((out.length - 1) / 2))
        if (span >= 4) {
          const a0 = out[out.length - 1 - 2 * span]
          const a1 = out[out.length - 1 - span]
          const v1 = { x: a1.x - a0.x, y: a1.y - a0.y }
          const v2 = { x: p.x - a1.x, y: p.y - a1.y }
          const ang = Math.atan2(v1.x * v2.y - v1.y * v2.x, v1.x * v2.x + v1.y * v2.y)
          turn = Math.max(-0.07, Math.min(0.07, ang / span))
        }
        // 向きは直近 HISTORY 歩の点に当てはめた直線で決める（1 歩ごとの画素のガタつきを平均する）。
        // 当てはめた向きは区間の真ん中の向きなので、曲がり具合の分だけ先端の向きに補正する
        const window = out.slice(-HISTORY)
        const fitted = fitDirection(window, d)
        if (fitted) d = rotate(fitted, (turn * (window.length - 1)) / 2)
      } else if (turn !== 0) {
        // 塊の中: 直前の曲がり具合を保って進む
        d = rotate(d, turn)
      }
      // 一周して戻ってきたら止める
      if (i > 20 && Math.hypot(p.x - seed!.x, p.y - seed!.y) < step) break
    }
    // 末尾の予測だけで進んだ部分は線ではないので落とす
    const tail = Math.max(coasting, occludedRun)
    return tail > 0 ? out.slice(0, out.length - tail) : out
  }

  const forward = walk(1)
  const backward = walk(-1)
  return [...backward.reverse(), seed, ...forward]
}

/** 経路を、弧の長さで等間隔に並べ直す（両端は必ず含める） */
export function resamplePath(path: Pixel[], spacing: number): Pixel[] {
  if (path.length < 2) return path.slice()
  const out: Pixel[] = [path[0]]
  let carry = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const b = path[i]
    const seg = Math.hypot(b.x - a.x, b.y - a.y)
    let t = spacing - carry
    while (t <= seg) {
      out.push({ x: a.x + ((b.x - a.x) * t) / seg, y: a.y + ((b.y - a.y) * t) / seg })
      t += spacing
    }
    carry = seg - (t - spacing)
  }
  const last = path[path.length - 1]
  const tail = out[out.length - 1]
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > spacing * 0.3) out.push(last)
  return out
}
