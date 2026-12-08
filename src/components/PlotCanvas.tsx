import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { Pixel, Rect } from '@plotpick/core'
import { useI18n } from '../i18n/context'

export interface Marker {
  pixel: Pixel
  label?: string
  /** calib: 校正点、data: 抽出した点、tick: 自動検出した目盛り（校正点を置ける候補） */
  kind: 'calib' | 'data' | 'tick'
  /** 一覧でホバー中など、強調表示する点 */
  highlight?: boolean
  /** 点の色（系列の色） */
  color?: string
  /** 選択中でない系列の点など、薄く表示する */
  dim?: boolean
  /** false ならホバー・クリックの対象にしない（選択中でない系列の点） */
  interactive?: boolean
  /** 読み取った誤差棒の端（画像の座標） */
  err?: { errTop?: number; errBottom?: number; errLeft?: number; errRight?: number }
}

interface Props {
  src: string
  width: number
  height: number
  markers: Marker[]
  onClick: (p: Pixel) => void
  /** 画像に重ねるレイヤー（色抽出のプレビュー等） */
  overlay?: string | null
  /** 破線で示す対象領域 */
  region?: Rect | null
  /** 除外領域（斜線で表示） */
  excludeRects?: Rect[]
  /** スポイトモード中はカーソルを変える */
  picking?: boolean
  /** true の間はドラッグで矩形を描ける */
  drawing?: boolean
  onRect?: (r: Rect) => void
  /**
   * 抽出済みの点へのホバー / クリックを受け取る（index は data マーカーの並び順）。
   * 指定したときだけ点の当たり判定を行い、点の上でのクリックは onClick ではなくこちらに渡す。
   */
  onHoverPoint?: (index: number | null) => void
  onPointClick?: (index: number) => void
  /** 抽出済みの点をドラッグで動かしたとき（離した時点で 1 回だけ呼ぶ） */
  onPointMove?: (index: number, to: Pixel) => void
  /** 抽出前の候補（点線の円で表示）。radius は元画像ピクセル */
  preview?: { points: Pixel[]; radius: number } | null
  /** たどった線（オレンジの折れ線で表示） */
  previewPaths?: Pixel[][]
  /** クリックがこの近く（表示ピクセルで SNAP_RADIUS 以内）なら、その位置に吸い付ける（検出した目盛りなど） */
  snapTargets?: Pixel[]
}

/** 点の当たり判定の半径（表示ピクセル） */
const HIT_RADIUS = 9
/** これ以上動かしたらクリックではなくドラッグとみなす（表示ピクセル） */
const DRAG_THRESHOLD = 3
/** 吸い付きの半径（表示ピクセル） */
const SNAP_RADIUS = 12

const LOUPE_SIZE = 140
const LOUPE_ZOOM = 4

function normRect(a: Pixel, b: Pixel): Rect {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }
}

/** 画像を表示し、クリック位置を元画像のピクセル座標で返す。拡大鏡・矩形ドラッグ付き。 */
export function PlotCanvas({
  src,
  width,
  height,
  markers,
  onClick,
  overlay,
  region,
  excludeRects = [],
  picking,
  drawing,
  onRect,
  onHoverPoint,
  onPointClick,
  onPointMove,
  preview,
  snapTargets = [],
  previewPaths = [],
}: Props) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<{ img: Pixel; screen: Pixel } | null>(null)
  const [displayWidth, setDisplayWidth] = useState(width)
  const [dragStart, setDragStart] = useState<Pixel | null>(null)
  const suppressClick = useRef(false)
  const [hit, setHit] = useState<number | null>(null)
  /** 点のドラッグ中: どの点を、どこから（表示座標）、今どこへ（元画像座標） */
  const [pointDrag, setPointDrag] = useState<{ index: number; start: Pixel; at: Pixel; moved: boolean } | null>(null)

  // 表示サイズを監視し、マーカーの見た目の大きさを一定に保つ
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setDisplayWidth(entry.contentRect.width || width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [width])

  /** 元画像ピクセル / 表示ピクセル */
  const s = width / displayWidth

  const locate = (e: MouseEvent) => {
    const rect = ref.current!.getBoundingClientRect()
    const k = width / rect.width
    return {
      img: { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k },
      screen: { x: e.clientX - rect.left, y: e.clientY - rect.top },
    }
  }

  const r = 5 * s
  const hitEnabled = !!onPointClick && !picking && !drawing

  /** カーソルに最も近い（半径内の）抽出済みの点 */
  const findHit = (img: Pixel): number | null => {
    if (!hitEnabled) return null
    let best: number | null = null
    let bestD = HIT_RADIUS * s
    let i = 0
    for (const m of markers) {
      if (m.kind !== 'data' || m.interactive === false) continue
      const d = Math.hypot(m.pixel.x - img.x, m.pixel.y - img.y)
      if (d <= bestD) {
        bestD = d
        best = i
      }
      i++
    }
    return best
  }

  const updateHit = (next: number | null) => {
    if (next === hit) return
    setHit(next)
    onHoverPoint?.(next)
  }

  const dragRect = dragStart && hover ? normRect(dragStart, hover.img) : null
  const dragging = !!pointDrag?.moved

  // ドラッグ中の点は、カーソルの位置に描く（点の番号は findHit と同じく、操作できる data の点だけを数える）
  const dataPositions = markers.flatMap((m, i) => (m.kind === 'data' && m.interactive !== false ? [i] : []))
  const draggedAt = dragging && pointDrag ? dataPositions[pointDrag.index] : -1
  const shownMarkers =
    draggedAt < 0 ? markers : markers.map((m, i) => (i === draggedAt ? { ...m, pixel: pointDrag!.at, highlight: true } : m))

  const className = [
    'plot-canvas',
    picking && 'picking',
    drawing && 'drawing',
    hit !== null && 'over-point',
    hit !== null && onPointMove && 'movable',
    dragging && 'dragging-point',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      ref={ref}
      className={className}
      onMouseDown={(e) => {
        if (drawing) {
          e.preventDefault()
          setDragStart(locate(e).img)
          return
        }
        if (!onPointMove) return
        const loc = locate(e)
        const h = findHit(loc.img)
        if (h !== null) {
          e.preventDefault()
          setPointDrag({ index: h, start: loc.screen, at: loc.img, moved: false })
        }
      }}
      onMouseMove={(e) => {
        const loc = locate(e)
        setHover(loc)
        if (pointDrag) {
          const moved =
            pointDrag.moved ||
            Math.hypot(loc.screen.x - pointDrag.start.x, loc.screen.y - pointDrag.start.y) >= DRAG_THRESHOLD
          setPointDrag({ ...pointDrag, at: loc.img, moved })
          return
        }
        updateHit(dragStart ? null : findHit(loc.img))
      }}
      onMouseUp={(e) => {
        if (pointDrag) {
          // 動かしていなければ、続く click でいつもどおり削除になる
          if (pointDrag.moved) {
            suppressClick.current = true
            onPointMove?.(pointDrag.index, locate(e).img)
          }
          setPointDrag(null)
          return
        }
        if (!dragStart) return
        const rect = normRect(dragStart, locate(e).img)
        setDragStart(null)
        if (rect.x1 - rect.x0 > 3 * s && rect.y1 - rect.y0 > 3 * s) {
          suppressClick.current = true
          onRect?.(rect)
        }
      }}
      onMouseLeave={() => {
        setHover(null)
        setDragStart(null)
        setPointDrag(null)
        updateHit(null)
      }}
      onClick={(e) => {
        if (suppressClick.current || drawing) {
          suppressClick.current = false
          return
        }
        const loc = locate(e)
        const h = findHit(loc.img)
        if (h !== null && onPointClick) {
          onPointClick(h)
          // 削除後、カーソルの下に別の点があればそれを次の候補にする
          updateHit(null)
          return
        }
        let at = loc.img
        let bestD = SNAP_RADIUS * s
        for (const t of snapTargets) {
          const d = Math.hypot(t.x - at.x, t.y - at.y)
          if (d <= bestD) {
            bestD = d
            at = t
          }
        }
        onClick(at)
      }}
    >
      <img src={src} alt={t.imageAlt} draggable={false} />
      {overlay && <img className="mask-overlay" src={overlay} alt="" draggable={false} />}
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <defs>
          <pattern id="hatch" width={8 * s} height={8 * s} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={8 * s} className="hatch-line" strokeWidth={2 * s} />
          </pattern>
        </defs>
        {region && (
          <rect
            className="region"
            x={region.x0}
            y={region.y0}
            width={region.x1 - region.x0}
            height={region.y1 - region.y0}
            strokeWidth={1.5 * s}
            strokeDasharray={`${6 * s} ${4 * s}`}
          />
        )}
        {[...excludeRects, ...(dragRect ? [dragRect] : [])].map((x, i) => (
          <rect
            key={i}
            className="exclude"
            x={x.x0}
            y={x.y0}
            width={x.x1 - x.x0}
            height={x.y1 - x.y0}
            fill="url(#hatch)"
            strokeWidth={1.5 * s}
          />
        ))}
        {previewPaths.map((path, i) => (
          <polyline
            key={`pp-${i}`}
            className="path-preview"
            points={path.map((p) => `${p.x},${p.y}`).join(' ')}
            strokeWidth={2.5 * s}
          />
        ))}
        {preview?.points.map((p, i) => (
          <circle
            key={`pv-${i}`}
            className="marker-preview"
            cx={p.x}
            cy={p.y}
            r={preview.radius + 3 * s}
            strokeWidth={1.5 * s}
            strokeDasharray={`${3 * s} ${2.5 * s}`}
          />
        ))}
        {shownMarkers.map((m, i) =>
          m.kind === 'calib' ? (
            <g key={i} className="marker-calib">
              <line x1={m.pixel.x - 2 * r} y1={m.pixel.y} x2={m.pixel.x + 2 * r} y2={m.pixel.y} strokeWidth={1.5 * s} />
              <line x1={m.pixel.x} y1={m.pixel.y - 2 * r} x2={m.pixel.x} y2={m.pixel.y + 2 * r} strokeWidth={1.5 * s} />
              <text x={m.pixel.x + 2.5 * r} y={m.pixel.y - 1.5 * r} fontSize={13 * s} strokeWidth={3 * s}>
                {m.label}
              </text>
            </g>
          ) : m.kind === 'data' && m.err ? (
            <g key={i} className="marker-err" style={m.color ? { stroke: m.color } : undefined}>
              {(m.err.errTop !== undefined || m.err.errBottom !== undefined) && (
                <line
                  x1={m.pixel.x}
                  x2={m.pixel.x}
                  y1={m.err.errTop ?? m.pixel.y}
                  y2={m.err.errBottom ?? m.pixel.y}
                  strokeWidth={2 * s}
                />
              )}
              {(m.err.errLeft !== undefined || m.err.errRight !== undefined) && (
                <line
                  y1={m.pixel.y}
                  y2={m.pixel.y}
                  x1={m.err.errLeft ?? m.pixel.x}
                  x2={m.err.errRight ?? m.pixel.x}
                  strokeWidth={2 * s}
                />
              )}
              {[m.err.errTop, m.err.errBottom].map(
                (y, k) => y !== undefined && <line key={`y${k}`} x1={m.pixel.x - r} x2={m.pixel.x + r} y1={y} y2={y} strokeWidth={2 * s} />,
              )}
              {[m.err.errLeft, m.err.errRight].map(
                (x, k) => x !== undefined && <line key={`x${k}`} y1={m.pixel.y - r} y2={m.pixel.y + r} x1={x} x2={x} strokeWidth={2 * s} />,
              )}
              <circle
                className="marker-data"
                cx={m.pixel.x}
                cy={m.pixel.y}
                r={r}
                strokeWidth={1.5 * s}
                style={m.color ? { stroke: m.color } : undefined}
              />
            </g>
          ) : m.kind === 'tick' ? (
            <circle key={i} className="marker-tick" cx={m.pixel.x} cy={m.pixel.y} r={r * 0.9} strokeWidth={1.5 * s} />
          ) : (
            <circle
              key={i}
              className={m.dim ? 'marker-data dim' : 'marker-data'}
              cx={m.pixel.x}
              cy={m.pixel.y}
              r={m.dim ? r * 0.8 : r}
              strokeWidth={1.5 * s}
              style={m.color ? { stroke: m.color } : undefined}
            />
          ),
        )}
        {/* 強調表示は最前面に描く */}
        {shownMarkers
          .filter((m) => m.highlight)
          .map((m, i) => (
            <g key={`hl-${i}`} className="marker-highlight">
              <circle cx={m.pixel.x} cy={m.pixel.y} r={r * 3} strokeWidth={2 * s} className="hl-ring" />
              <circle cx={m.pixel.x} cy={m.pixel.y} r={r * 1.4} strokeWidth={2.5 * s} className="hl-dot" />
              <line x1={m.pixel.x - r * 5} y1={m.pixel.y} x2={m.pixel.x - r * 3} y2={m.pixel.y} strokeWidth={2 * s} />
              <line x1={m.pixel.x + r * 3} y1={m.pixel.y} x2={m.pixel.x + r * 5} y2={m.pixel.y} strokeWidth={2 * s} />
              <line x1={m.pixel.x} y1={m.pixel.y - r * 5} x2={m.pixel.x} y2={m.pixel.y - r * 3} strokeWidth={2 * s} />
              <line x1={m.pixel.x} y1={m.pixel.y + r * 3} x2={m.pixel.x} y2={m.pixel.y + r * 5} strokeWidth={2 * s} />
            </g>
          ))}
      </svg>

      {hover && hit !== null && !dragging && (
        <div className="point-tip" style={{ left: hover.screen.x + 14, top: hover.screen.y + 14 }}>
          {t.pointTip(hit + 1)}
        </div>
      )}

      {hover && !dragStart && (hit === null || dragging) && (
        <div
          className="loupe"
          style={{
            width: LOUPE_SIZE,
            height: LOUPE_SIZE,
            left: hover.screen.x + 20,
            top: hover.screen.y + 20,
            backgroundImage: `url(${src})`,
            backgroundSize: `${displayWidth * LOUPE_ZOOM}px ${(height / s) * LOUPE_ZOOM}px`,
            backgroundPosition: `${-hover.screen.x * LOUPE_ZOOM + LOUPE_SIZE / 2}px ${-hover.screen.y * LOUPE_ZOOM + LOUPE_SIZE / 2}px`,
          }}
        >
          <div className="loupe-cross" />
        </div>
      )}
    </div>
  )
}
