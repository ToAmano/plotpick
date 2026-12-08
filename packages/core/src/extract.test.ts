import { describe, expect, it } from 'vitest'
import {
  colorDistance,
  classifyMask,
  colorMask,
  detectMarkers,
  findBlobs,
  hexToRgb,
  rgbToHex,
  sampleColor,
  suggestTolerance,
  traceLine,
  type PixelBuffer,
  type RGB,
} from './extract.ts'

const WHITE: RGB = { r: 255, g: 255, b: 255 }
const RED: RGB = { r: 220, g: 20, b: 20 }
const BLUE: RGB = { r: 20, g: 60, b: 220 }

function makeImage(w: number, h: number, fill = WHITE): PixelBuffer {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) data.set([fill.r, fill.g, fill.b, 255], i * 4)
  return { width: w, height: h, data }
}

function setPx(img: PixelBuffer, x: number, y: number, c: RGB) {
  img.data.set([c.r, c.g, c.b, 255], (y * img.width + x) * 4)
}

/** 太さ 3px の線 y = f(x) を描く */
function drawLine(img: PixelBuffer, f: (x: number) => number, c: RGB) {
  for (let x = 0; x < img.width; x++) {
    const y = Math.round(f(x))
    for (let dy = -1; dy <= 1; dy++) if (y + dy >= 0 && y + dy < img.height) setPx(img, x, y + dy, c)
  }
}

describe('colorMask', () => {
  it('許容差内の色だけを拾う', () => {
    const img = makeImage(10, 10)
    setPx(img, 2, 3, RED)
    setPx(img, 5, 5, { r: 200, g: 40, b: 30 }) // 近い赤（アンチエイリアス相当）
    setPx(img, 7, 7, BLUE)
    const m = colorMask(img, RED, 40)
    expect(m.count).toBe(2)
    expect(m.data[3 * 10 + 2]).toBe(1)
    expect(m.data[7 * 10 + 7]).toBe(0)
  })

  it('領域外は無視する', () => {
    const img = makeImage(10, 10)
    setPx(img, 1, 1, RED)
    setPx(img, 8, 8, RED)
    expect(colorMask(img, RED, 10, { x0: 5, y0: 5, x1: 9, y1: 9 }).count).toBe(1)
  })
})

describe('traceLine', () => {
  it('直線を中心線に沿ってトレースする', () => {
    const img = makeImage(100, 100)
    drawLine(img, (x) => 80 - 0.5 * x, RED)
    const pts = traceLine(colorMask(img, RED, 30), 10)
    expect(pts.length).toBe(10)
    // 列 x の中心は x+0.5、行 y の中心は y+0.5
    for (const p of pts) expect(Math.abs(p.y - (80 - 0.5 * (p.x - 0.5) + 0.5))).toBeLessThan(0.6)
  })

  it('交差する別色の線に引きずられない', () => {
    const img = makeImage(100, 100)
    drawLine(img, (x) => 20 + 0.6 * x, BLUE)
    drawLine(img, (x) => 50 + 20 * Math.sin(x / 15), RED)
    const pts = traceLine(colorMask(img, RED, 30), 5)
    for (const p of pts) expect(Math.abs(p.y - (50 + 20 * Math.sin((p.x - 0.5) / 15)) - 0.5)).toBeLessThan(2)
  })

  it('同色の別ラン（ノイズ）より直前の点に近いランを選ぶ', () => {
    const img = makeImage(50, 100)
    drawLine(img, () => 50, RED)
    for (let x = 20; x < 25; x++) setPx(img, x, 10, RED) // 遠くのノイズ
    const pts = traceLine(colorMask(img, RED, 30), 1)
    expect(pts.every((p) => Math.abs(p.y - 50.5) < 1)).toBe(true)
  })

  it('線のない列はスキップする', () => {
    const img = makeImage(40, 40)
    for (let x = 0; x < 10; x++) setPx(img, x, 20, RED)
    for (let x = 30; x < 40; x++) setPx(img, x, 20, RED)
    const pts = traceLine(colorMask(img, RED, 30), 5)
    expect(pts.every((p) => p.x < 10 || p.x > 30)).toBe(true)
  })
})

describe('sampleColor', () => {
  it('線を少し外してクリックしても線の色を拾う', () => {
    const img = makeImage(20, 20)
    setPx(img, 10, 10, RED)
    expect(sampleColor(img, { x: 12, y: 9 })).toEqual(RED)
  })
})

it('hex 変換は往復で一致する', () => {
  expect(hexToRgb(rgbToHex(RED))).toEqual(RED)
})

/** 中心 (cx, cy)・半径 r の円を描く。hollow なら太さ 1.5px のリング */
function drawCircle(img: PixelBuffer, cx: number, cy: number, r: number, c: RGB, hollow = false) {
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) {
    for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      if (d <= r && (!hollow || d >= r - 1.5)) setPx(img, x, y, c)
    }
  }
}

describe('findBlobs / detectMarkers', () => {
  it('塗りつぶし・中抜きのマーカーの中心を求める', () => {
    const img = makeImage(100, 100)
    drawCircle(img, 20, 30, 4, RED)
    drawCircle(img, 70, 60, 5, RED, true)
    const pts = detectMarkers(colorMask(img, RED, 30))
    expect(pts).toHaveLength(2)
    expect(pts[0].x).toBeCloseTo(20, 0)
    expect(pts[0].y).toBeCloseTo(30, 0)
    expect(pts[1].x).toBeCloseTo(70, 0)
    expect(pts[1].y).toBeCloseTo(60, 0)
  })

  it('小さなノイズを除外する', () => {
    const img = makeImage(50, 50)
    drawCircle(img, 25, 25, 4, RED)
    setPx(img, 5, 5, RED)
    setPx(img, 40, 10, RED)
    expect(detectMarkers(colorMask(img, RED, 30), { minArea: 4 })).toHaveLength(1)
  })

  it('斜めにつながったピクセルは 1 つの塊とみなす（8 近傍）', () => {
    const img = makeImage(10, 10)
    for (let i = 0; i < 5; i++) setPx(img, i, i, RED)
    const blobs = findBlobs(colorMask(img, RED, 10))
    expect(blobs).toHaveLength(1)
    expect(blobs[0].area).toBe(5)
  })

  it('結果は x の昇順', () => {
    const img = makeImage(100, 40)
    for (const x of [80, 10, 50, 30]) drawCircle(img, x, 20, 3, RED)
    expect(detectMarkers(colorMask(img, RED, 30)).map((p) => Math.round(p.x))).toEqual([10, 30, 50, 80])
  })
})

describe('重なったマーカーの分割', () => {
  it('2 個重なった塊を 2 点に分ける', () => {
    const img = makeImage(120, 60)
    for (const x of [15, 40, 95]) drawCircle(img, x, 30, 5, RED)
    drawCircle(img, 62, 30, 5, RED)
    drawCircle(img, 69, 30, 5, RED) // 62 と重なる
    const pts = detectMarkers(colorMask(img, RED, 30))
    expect(pts).toHaveLength(5)
    expect(pts[2].x).toBeCloseTo(62, 0)
    expect(pts[3].x).toBeCloseTo(69, 0)
  })

  it('単独マーカーの大きさのばらつきでは分割しない', () => {
    const img = makeImage(120, 40)
    ;[4, 4.5, 5, 4.5, 5].forEach((r, i) => drawCircle(img, 12 + i * 24, 20, r, RED))
    expect(detectMarkers(colorMask(img, RED, 30))).toHaveLength(5)
  })
})

describe('除外範囲', () => {
  it('除外矩形の中は対象外', () => {
    const img = makeImage(50, 50)
    drawCircle(img, 10, 10, 4, RED)
    drawCircle(img, 40, 40, 4, RED)
    const m = colorMask(img, RED, 30, undefined, [{ x0: 0, y0: 0, x1: 20, y1: 20 }])
    expect(detectMarkers(m)).toHaveLength(1)
  })
})

describe('suggestTolerance', () => {
  // 暗い背景に淡い青のマーカーと薄灰色の線（ダークモードの PDF ビューアで撮った図を想定）
  const DARK: RGB = { r: 47, g: 51, b: 64 }
  const PALE_BLUE: RGB = { r: 163, g: 196, b: 250 }
  const LIGHT_GRAY: RGB = { r: 196, g: 197, b: 208 }

  function darkPlot() {
    const img = makeImage(200, 100, DARK)
    drawLine(img, (x) => 20 + x * 0.3, LIGHT_GRAY)
    for (const x of [30, 80, 130, 170]) drawCircle(img, x, 70, 5, PALE_BLUE)
    return img
  }

  it('近い色（灰色の線）を巻き込まない許容差を返す', () => {
    const img = darkPlot()
    const tol = suggestTolerance(img, PALE_BLUE)
    expect(tol).toBeLessThan(colorDistance(PALE_BLUE, LIGHT_GRAY))
    // その許容差で灰色の線を拾わず、マーカーだけが 4 個取れる
    expect(detectMarkers(colorMask(img, PALE_BLUE, tol))).toHaveLength(4)
  })

  it('固定の許容差 60 では灰色の線を巻き込む（回帰の確認）', () => {
    const img = darkPlot()
    expect(colorMask(img, PALE_BLUE, 60).count).toBeGreaterThan(colorMask(img, PALE_BLUE, 25).count * 2)
  })

  it('紛らわしい色がなければ大きめの許容差を返す', () => {
    const img = makeImage(100, 100)
    drawLine(img, (x) => 50 + 0.2 * x, RED)
    expect(suggestTolerance(img, RED)).toBeGreaterThanOrEqual(60)
  })
})

describe('classifyMask', () => {
  it('線は line', () => {
    const img = makeImage(200, 100)
    drawLine(img, (x) => 50 + 20 * Math.sin(x / 20), RED)
    expect(classifyMask(colorMask(img, RED, 30))).toBe('line')
  })

  it('破線も line', () => {
    const img = makeImage(200, 100)
    for (let x = 0; x < 200; x++) if (x % 16 < 10) for (let dy = -1; dy <= 1; dy++) setPx(img, x, 50 + dy, RED)
    expect(classifyMask(colorMask(img, RED, 30))).toBe('line')
  })

  it('マーカーが並んでいれば points（縦に積み重なっていても）', () => {
    const img = makeImage(200, 200)
    for (const [x, y] of [[10, 30], [10, 80], [12, 140], [60, 60], [110, 90], [160, 120]]) drawCircle(img, x, y, 5, RED)
    expect(classifyMask(colorMask(img, RED, 30))).toBe('points')
  })

  it('一致なしは null', () => {
    expect(classifyMask(colorMask(makeImage(20, 20), RED, 10))).toBeNull()
  })
})

describe('traceLine の架空点防止', () => {
  it('同じ列付近に縦に並ぶ別々の塊を平均しない', () => {
    const img = makeImage(40, 200)
    drawCircle(img, 10, 40, 4, RED)
    drawCircle(img, 13, 150, 4, RED)
    const pts = traceLine(colorMask(img, RED, 30), 20)
    // どの点も、どちらかのマーカーの近くにある（中間の y≈95 付近に点がない）
    expect(pts.every((p) => Math.abs(p.y - 40) < 6 || Math.abs(p.y - 150) < 6)).toBe(true)
  })
})
