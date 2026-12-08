/**
 * 誤差棒（エラーバー）の読み取り。純粋関数のみ。
 *
 * マーカーの中心から上下（と左右）へインクをたどり、途切れたところを誤差棒の端とする。
 * マーカーの大きさを超えて伸びていなければ、その向きの誤差棒は無いとみなす。
 * 端の位置は画像のピクセル座標で持ち、データの値への変換は軸の設定（Transform）で行う。
 */
import type { DataPoint, Pixel, Transform } from './calibration.ts'

/** 誤差棒の端（画像のピクセル座標）を持てる点 */
export interface ErrorPixel extends Pixel {
  /** 縦の誤差棒の端の y（上端・下端。画像の y は下向きなので、値の大小とは逆） */
  errTop?: number
  errBottom?: number
  /** 横の誤差棒の端の x */
  errLeft?: number
  errRight?: number
}

/** 誤差の範囲を持てるデータ点 */
export interface ErrorDataPoint extends DataPoint {
  yLow?: number
  yHigh?: number
  xLow?: number
  xHigh?: number
}

export interface ErrorBarOptions {
  /** マーカーの半径（px）。これを超えて伸びていなければ誤差棒は無いとみなす */
  radius: number
  /** 途切れとして飛び越える長さ（px） */
  maxGap?: number
  /** たどる最大の長さ（px） */
  maxLength?: number
  /**
   * どの向きの誤差棒を測るか（既定は y = 縦だけ）。
   * 横は、マーカーを横切るデータの線を誤差棒と取り違えやすいので、横の誤差棒がある図でだけ指定する
   */
  directions?: 'y' | 'x' | 'both'
}

/**
 * 1 つのマーカーの誤差棒を測る。isInk はその位置にインク（誤差棒の色）があるか
 */
export function measureErrorBars(isInk: (x: number, y: number) => boolean, center: Pixel, opts: ErrorBarOptions): ErrorPixel {
  const { radius, maxGap = 2, maxLength = 2000, directions = 'y' } = opts
  const cx = Math.round(center.x)
  const cy = Math.round(center.y)
  // 誤差棒は 1〜2px ずれて描かれることがあるので、線の幅方向に ±1px まで見る
  const vertical = (y: number) => isInk(cx, y) || isInk(cx - 1, y) || isInk(cx + 1, y)
  const horizontal = (x: number) => isInk(x, cy) || isInk(x, cy - 1) || isInk(x, cy + 1)

  /** 中心から dir 方向へ、インクが続く最後の位置までの距離 */
  const reach = (has: (d: number) => boolean) => {
    let last = 0
    let gap = 0
    for (let d = 1; d <= maxLength; d++) {
      if (has(d)) {
        last = d
        gap = 0
      } else if (++gap > maxGap) break
    }
    return last
  }

  const out: ErrorPixel = { x: center.x, y: center.y }
  const min = radius + 2
  const ys = directions !== 'x'
  const xs = directions !== 'y'
  const up = ys ? reach((d) => vertical(cy - d)) : 0
  const down = ys ? reach((d) => vertical(cy + d)) : 0
  const left = xs ? reach((d) => horizontal(cx - d)) : 0
  const right = xs ? reach((d) => horizontal(cx + d)) : 0
  // 上下（左右）の片方だけが伸びている場合もある（片側の誤差棒）。伸びている側だけを記録する
  if (up > min) out.errTop = cy - up
  if (down > min) out.errBottom = cy + down
  if (left > min) out.errLeft = cx - left
  if (right > min) out.errRight = cx + right
  return out
}

/** 誤差棒の端も含めて、データの値に変換する */
export function toErrorDataPoint(p: ErrorPixel, t: Transform): ErrorDataPoint {
  const d: ErrorDataPoint = t(p)
  const ys = [p.errTop, p.errBottom].filter((v): v is number => v !== undefined).map((y) => t({ x: p.x, y }).y)
  const xs = [p.errLeft, p.errRight].filter((v): v is number => v !== undefined).map((x) => t({ x, y: p.y }).x)
  // 片側だけのときは、もう片側は点の値そのもの
  if (ys.length) {
    d.yLow = Math.min(d.y, ...ys)
    d.yHigh = Math.max(d.y, ...ys)
  }
  if (xs.length) {
    d.xLow = Math.min(d.x, ...xs)
    d.xHigh = Math.max(d.x, ...xs)
  }
  return d
}

/** 点に誤差棒の情報があるか */
export const hasErrorBars = (p: ErrorPixel) =>
  p.errTop !== undefined || p.errBottom !== undefined || p.errLeft !== undefined || p.errRight !== undefined
