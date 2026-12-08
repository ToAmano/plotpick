/**
 * 軸キャリブレーション（純粋関数のみ。UI・プラットフォーム非依存）
 *
 * WebPlotDigitizer と同じ 4 点方式:
 *   X1, X2 … X 軸上の 2 点（x 値が既知）
 *   Y1, Y2 … Y 軸上の 2 点（y 値が既知）
 * 画像が多少回転・せん断していても正しく変換できるよう、
 * 「データ座標 = A・ピクセル + b」のアフィン変換を解く。
 */

export interface Pixel {
  x: number
  y: number
}

export interface CalibrationPoint {
  pixel: Pixel
  /** その点が表す軸上の値 */
  value: number
}

export interface Calibration {
  x1: CalibrationPoint
  x2: CalibrationPoint
  y1: CalibrationPoint
  y2: CalibrationPoint
  logX: boolean
  logY: boolean
}

export interface DataPoint {
  x: number
  y: number
}

export type Transform = (p: Pixel) => DataPoint

/** 画面側で各言語の文言に置き換えるため、原因を code で区別する */
export type CalibrationErrorCode = 'collinear' | 'logNonPositive' | 'sameX' | 'sameY'

export class CalibrationError extends Error {
  readonly code: CalibrationErrorCode
  constructor(code: CalibrationErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

/** 3x3 連立一次方程式をクラメルの公式で解く */
function solve3(m: number[][], r: number[]): [number, number, number] {
  const det = (a: number[][]) =>
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
    a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
    a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])

  const d = det(m)
  if (Math.abs(d) < 1e-12) {
    throw new CalibrationError('collinear', 'キャリブレーション点が一直線上にあるか重なっています')
  }
  const col = (i: number) => m.map((row, k) => row.map((v, j) => (j === i ? r[k] : v)))
  return [det(col(0)) / d, det(col(1)) / d, det(col(2)) / d]
}

function toLinear(value: number, log: boolean): number {
  if (!log) return value
  if (value <= 0) throw new CalibrationError('logNonPositive', '対数軸の値は正である必要があります')
  return Math.log10(value)
}

export function buildTransform(c: Calibration): Transform {
  const vx1 = toLinear(c.x1.value, c.logX)
  const vx2 = toLinear(c.x2.value, c.logX)
  const vy1 = toLinear(c.y1.value, c.logY)
  const vy2 = toLinear(c.y2.value, c.logY)
  if (vx1 === vx2) throw new CalibrationError('sameX', 'X1 と X2 の値が同じです')
  if (vy1 === vy2) throw new CalibrationError('sameY', 'Y1 と Y2 の値が同じです')

  const X1 = c.x1.pixel
  const X2 = c.x2.pixel
  const Y1 = c.y1.pixel
  const Y2 = c.y2.pixel
  const dX = { x: X2.x - X1.x, y: X2.y - X1.y }
  const dY = { x: Y2.x - Y1.x, y: Y2.y - Y1.y }

  // x = a·px + b·py + c  （Y 軸方向に動いても x は変わらない）
  const [ax, bx, cx] = solve3(
    [
      [X1.x, X1.y, 1],
      [X2.x, X2.y, 1],
      [dY.x, dY.y, 0],
    ],
    [vx1, vx2, 0],
  )
  // y = a·px + b·py + c  （X 軸方向に動いても y は変わらない）
  const [ay, by, cy] = solve3(
    [
      [Y1.x, Y1.y, 1],
      [Y2.x, Y2.y, 1],
      [dX.x, dX.y, 0],
    ],
    [vy1, vy2, 0],
  )

  return (p) => {
    const lx = ax * p.x + bx * p.y + cx
    const ly = ay * p.x + by * p.y + cy
    return {
      x: c.logX ? 10 ** lx : lx,
      y: c.logY ? 10 ** ly : ly,
    }
  }
}
