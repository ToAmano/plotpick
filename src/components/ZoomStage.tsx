import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { useI18n } from '../i18n/context'

interface Props {
  /** 元画像の大きさ */
  width: number
  height: number
  children: ReactNode
}

/** 画像の周りの余白（表示ピクセル） */
const PAD = 24
/** 最大の拡大率（表示ピクセル / 元画像ピクセル） */
const MAX_SCALE = 8
const STEP = 1.25

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)

/**
 * 画像の拡大・移動。
 * - ピンチ / ⌘・Ctrl + スクロールで、カーソルの位置を中心に拡大縮小
 * - スペースを押しながらドラッグ、または中ボタンのドラッグで移動（スクロール）
 * - キーボードの + / − / 0（全体表示）
 * 中身（PlotCanvas）は幅いっぱいに描かれるので、ここで幅を変えるだけで拡大できる
 */
export function ZoomStage({ width, height, children }: Props) {
  const { t } = useI18n()
  const stageRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<{ w: number; h: number } | null>(null)
  /** 全体表示を 1 とした倍率 */
  const [zoom, setZoom] = useState(1)
  const [spaceDown, setSpaceDown] = useState(false)
  const [panning, setPanning] = useState(false)

  // 拡大の中心: 画面上の位置と、そこが画像のどの割合の位置か。拡大後にスクロールを合わせるのに使う
  const anchor = useRef<{ clientX: number; clientY: number; rx: number; ry: number } | null>(null)
  const suppressClick = useRef(false)

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 全体表示のときの倍率（元画像より大きくはしない）
  const fit = stage ? Math.max(0.01, Math.min(1, (stage.w - PAD * 2) / width, (stage.h - PAD * 2) / height)) : 1
  const maxZoom = Math.max(1, MAX_SCALE / fit)
  const scale = fit * zoom

  // ホイール・キーボードのハンドラーから最新の値を読むため
  const latest = useRef({ zoom, maxZoom })
  useEffect(() => {
    latest.current = { zoom, maxZoom }
  })

  /** 倍率を変える。clientX/Y を中心に（省略時は表示領域の中央） */
  const zoomTo = (next: number, clientX?: number, clientY?: number) => {
    const el = stageRef.current
    const box = boxRef.current
    if (!el || !box) return
    const z = Math.min(latest.current.maxZoom, Math.max(1, next))
    if (z === latest.current.zoom) return
    const s = el.getBoundingClientRect()
    const b = box.getBoundingClientRect()
    const cx = clientX ?? s.left + s.width / 2
    const cy = clientY ?? s.top + s.height / 2
    anchor.current = { clientX: cx, clientY: cy, rx: (cx - b.left) / b.width, ry: (cy - b.top) / b.height }
    setZoom(z)
  }
  const zoomRef = useRef(zoomTo)
  useEffect(() => {
    zoomRef.current = zoomTo
  })

  // 拡大後、中心にした点が同じ画面位置に来るようスクロールする
  useLayoutEffect(() => {
    const a = anchor.current
    const el = stageRef.current
    const box = boxRef.current
    if (!a || !el || !box) return
    anchor.current = null
    const b = box.getBoundingClientRect()
    el.scrollLeft += b.left + a.rx * b.width - a.clientX
    el.scrollTop += b.top + a.ry * b.height - a.clientY
  }, [zoom])

  // ピンチ（トラックパッド）/ ⌘・Ctrl + ホイール。preventDefault するため passive: false で登録する
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      zoomRef.current(latest.current.zoom * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // キーボード: スペース（押している間は移動モード）、+ / − / 0
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === ' ') {
        // ボタンにフォーカスがあるときの「押す」操作やページのスクロールを止める
        e.preventDefault()
        setSpaceDown(true)
      } else if (e.key === '+' || e.key === '=') zoomRef.current(latest.current.zoom * STEP)
      else if (e.key === '-') zoomRef.current(latest.current.zoom / STEP)
      else if (e.key === '0') zoomRef.current(1)
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') setSpaceDown(false)
    }
    const onBlur = () => setSpaceDown(false)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  /** 移動（スクロール）を始める。終わるまで window でマウスを追う */
  const startPan = (e: ReactMouseEvent) => {
    const el = stageRef.current
    if (!el) return
    e.preventDefault()
    e.stopPropagation()
    const start = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
    setPanning(true)
    const onMove = (ev: MouseEvent) => {
      el.scrollLeft = start.left - (ev.clientX - start.x)
      el.scrollTop = start.top - (ev.clientY - start.y)
    }
    const onUp = () => {
      setPanning(false)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const className = ['stage', spaceDown && 'pan-ready', panning && 'panning'].filter(Boolean).join(' ')

  return (
    <section className="stage-wrap">
      <div
        ref={stageRef}
        className={className}
        onMouseDownCapture={(e) => {
          // 中ボタン、またはスペースを押しながらの左ボタンは移動。画像側（点の追加など）には渡さない
          if (e.button === 1 || (spaceDown && e.button === 0)) {
            suppressClick.current = e.button === 0
            startPan(e)
          }
        }}
        onClickCapture={(e) => {
          if (suppressClick.current) {
            suppressClick.current = false
            e.stopPropagation()
          }
        }}
      >
        <div ref={boxRef} className="zoom-box" style={{ width: width * scale, height: height * scale }}>
          {children}
        </div>
      </div>
      <div className="zoom-bar" title={t.zoomHint}>
        <button className="btn ghost" onClick={() => zoomTo(zoom / STEP)} disabled={zoom <= 1} aria-label={t.zoomOut}>
          −
        </button>
        <span className="zoom-value">{Math.round(scale * 100)}%</span>
        <button className="btn ghost" onClick={() => zoomTo(zoom * STEP)} disabled={zoom >= maxZoom} aria-label={t.zoomIn}>
          ＋
        </button>
        <button className="btn ghost" onClick={() => zoomTo(1)} disabled={zoom === 1}>
          {t.zoomFit}
        </button>
      </div>
    </section>
  )
}
