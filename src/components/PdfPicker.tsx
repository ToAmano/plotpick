import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/context'
import { closePdf, openPdf, renderPage, renderRegion, type PdfDocument } from '../pdf/pdf'

interface Props {
  file: File
  /** 取り込んだ画像（PNG）と、その名前 */
  onPick: (image: Blob, name: string) => void
  onClose: () => void
}

/** PDF の単位（1/72 inch）での矩形 */
interface Region {
  x: number
  y: number
  width: number
  height: number
}

/**
 * PDF のページを表示し、図の範囲をドラッグで選んで画像として取り込む。
 * 選んだ範囲は高い解像度で描き直すので、スクリーンショットより抽出の精度が上がる。
 * file が変わるときは key で作り直す前提（中で状態をリセットしない）
 */
export function PdfPicker({ file, onPick, onClose }: Props) {
  const { t } = useI18n()
  const [doc, setDoc] = useState<PdfDocument | null>(null)
  const [error, setError] = useState(false)
  const [pageNumber, setPageNumber] = useState(1)
  const [page, setPage] = useState<{ width: number; height: number; scale: number } | null>(null)
  const [selection, setSelection] = useState<Region | null>(null)
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    let opened: PdfDocument | null = null
    file
      .arrayBuffer()
      .then(openPdf)
      .then((d) => {
        opened = d
        if (cancelled) closePdf(d)
        else setDoc(d)
      })
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
      if (opened) closePdf(opened)
    }
  }, [file])

  // ページを表示領域に収まる大きさで描く（画面の解像度に合わせてくっきり）
  useEffect(() => {
    const canvas = canvasRef.current
    const view = viewRef.current
    if (!doc || !canvas || !view) return
    let cancelled = false
    void (async () => {
      const p = await doc.getPage(pageNumber)
      const base = p.getViewport({ scale: 1 })
      const fit = Math.min((view.clientWidth - 32) / base.width, (view.clientHeight - 32) / base.height)
      const dpr = window.devicePixelRatio || 1
      await renderPage(doc, pageNumber, fit * dpr, canvas)
      if (cancelled) return
      canvas.style.width = `${base.width * fit}px`
      canvas.style.height = `${base.height * fit}px`
      setPage({ width: base.width, height: base.height, scale: fit })
    })()
    return () => {
      cancelled = true
    }
  }, [doc, pageNumber])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const numPages = doc?.numPages ?? 0
  const goTo = (n: number) => {
    setPageNumber(Math.min(numPages, Math.max(1, n)))
    setSelection(null)
  }

  /** 画面上の位置を PDF の単位に（ページの外はページの端に寄せる） */
  const toPdf = (clientX: number, clientY: number) => {
    const r = canvasRef.current!.getBoundingClientRect()
    const s = page!.scale
    return {
      x: Math.min(page!.width, Math.max(0, (clientX - r.left) / s)),
      y: Math.min(page!.height, Math.max(0, (clientY - r.top) / s)),
    }
  }

  const pick = async (region?: Region) => {
    if (!doc) return
    setBusy(true)
    try {
      const blob = await renderRegion(doc, pageNumber, region)
      const base = file.name.replace(/\.pdf$/i, '')
      onPick(blob, `${base}-p${pageNumber}.png`)
    } finally {
      setBusy(false)
    }
  }

  const sel = selection && page ? selection : null

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal pdf-picker" role="dialog" aria-label={t.pdfTitle}>
        <div className="pdf-head">
          <strong className="pdf-name" title={file.name}>
            {file.name}
          </strong>
          <div className="pdf-nav">
            <button className="btn ghost" disabled={pageNumber <= 1} onClick={() => goTo(pageNumber - 1)} aria-label={t.pdfPrev}>
              ←
            </button>
            <span>{numPages ? t.pdfPage(pageNumber, numPages) : '…'}</span>
            <button
              className="btn ghost"
              disabled={pageNumber >= numPages}
              onClick={() => goTo(pageNumber + 1)}
              aria-label={t.pdfNext}
            >
              →
            </button>
          </div>
        </div>

        <div className="pdf-view" ref={viewRef}>
          {error ? (
            <p className="error">{t.pdfError}</p>
          ) : (
            <div
              className="pdf-page"
              onMouseDown={(e) => {
                if (!page) return
                e.preventDefault()
                // ドラッグ中はページの外に出ても追えるよう、window でマウスを追う
                const start = toPdf(e.clientX, e.clientY)
                let current: Region = { ...start, width: 0, height: 0 }
                setSelection(current)
                const onMove = (ev: globalThis.MouseEvent) => {
                  const p = toPdf(ev.clientX, ev.clientY)
                  current = {
                    x: Math.min(start.x, p.x),
                    y: Math.min(start.y, p.y),
                    width: Math.abs(p.x - start.x),
                    height: Math.abs(p.y - start.y),
                  }
                  setSelection(current)
                }
                const onUp = () => {
                  window.removeEventListener('mousemove', onMove)
                  window.removeEventListener('mouseup', onUp)
                  // 小さすぎる選択（ただのクリック）は取り消す
                  if (current.width < 8 || current.height < 8) setSelection(null)
                }
                window.addEventListener('mousemove', onMove)
                window.addEventListener('mouseup', onUp)
              }}
            >
              <canvas ref={canvasRef} />
              {sel && (
                <div
                  className="pdf-selection"
                  style={{
                    left: sel.x * page!.scale,
                    top: sel.y * page!.scale,
                    width: sel.width * page!.scale,
                    height: sel.height * page!.scale,
                  }}
                />
              )}
            </div>
          )}
        </div>

        <div className="pdf-foot">
          <span className="hint small">{t.pdfHint}</span>
          <div className="actions">
            <button className="btn ghost" onClick={onClose}>
              {t.cancel}
            </button>
            <button className="btn" disabled={!doc || busy} onClick={() => void pick()}>
              {t.pdfWholePage}
            </button>
            <button className="btn primary" disabled={!sel || sel.width < 8 || busy} onClick={() => sel && void pick(sel)}>
              {busy ? t.pdfRendering : t.pdfUseSelection}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
