/**
 * PDF の読み込みと描画（pdf.js）。最初の表示を軽くするため、PDF を開いたときに初めて読み込む。
 * PDF はブラウザの中だけで処理し、サーバーには送らない。
 */
import type { PDFDocumentProxy } from 'pdfjs-dist'

let lib: Promise<typeof import('pdfjs-dist')> | null = null

function pdfjs() {
  lib ??= Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([m, worker]) => {
    m.GlobalWorkerOptions.workerSrc = worker.default
    return m
  })
  return lib
}

export type PdfDocument = PDFDocumentProxy

export async function openPdf(data: ArrayBuffer): Promise<PdfDocument> {
  const { getDocument } = await pdfjs()
  return getDocument({ data: new Uint8Array(data) }).promise
}

/** ページを scale 倍で canvas に描く */
export async function renderPage(doc: PdfDocument, pageNumber: number, scale: number, canvas: HTMLCanvasElement) {
  const page = await doc.getPage(pageNumber)
  const viewport = page.getViewport({ scale })
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  const ctx = canvas.getContext('2d')!
  // 透明な部分は白にする（PDF の背景は白として扱う）
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas, viewport }).promise
  return { width: viewport.width / scale, height: viewport.height / scale }
}

/** 取り込むときの長辺の目安（px）。ベクターの図はこのくらいの解像度で描き直すと抽出の精度が上がる */
const TARGET = 2400
/** 描くページ全体の画素数の上限（メモリを使いすぎないように） */
const MAX_PAGE_PIXELS = 40_000_000

/**
 * ページの一部（region は PDF の単位 = 1/72 inch。省略時はページ全体）を高い解像度で描き直し、PNG にする
 */
export async function renderRegion(
  doc: PdfDocument,
  pageNumber: number,
  region?: { x: number; y: number; width: number; height: number },
): Promise<Blob> {
  const page = await doc.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const r = region ?? { x: 0, y: 0, width: base.width, height: base.height }
  let scale = Math.max(2, Math.min(8, TARGET / Math.max(r.width, r.height)))
  scale = Math.min(scale, Math.sqrt(MAX_PAGE_PIXELS / (base.width * base.height)))
  const full = document.createElement('canvas')
  await renderPage(doc, pageNumber, scale, full)
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(r.width * scale))
  out.height = Math.max(1, Math.round(r.height * scale))
  out.getContext('2d')!.drawImage(full, Math.round(r.x * scale), Math.round(r.y * scale), out.width, out.height, 0, 0, out.width, out.height)
  return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG にできませんでした'))), 'image/png'))
}

/** PDF を閉じて、pdf.js のワーカー側の資源も解放する */
export function closePdf(doc: PdfDocument): void {
  void doc.loadingTask.destroy()
}
