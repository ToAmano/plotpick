import { useCallback, useEffect, useRef, useState } from 'react'
import { isProjectFileName } from '@plotpick/core'

export interface LoadedImage {
  url: string
  width: number
  height: number
  name: string
  /** 自動抽出用の生ピクセル */
  pixels: ImageData
}

function readPixels(img: HTMLImageElement): ImageData {
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0)
  return ctx.getImageData(0, 0, c.width, c.height)
}

/** 画像のピクセルを PNG の data URL にする（プロジェクトファイルに埋め込む用） */
export function imageToDataUrl(pixels: ImageData): string {
  const c = document.createElement('canvas')
  c.width = pixels.width
  c.height = pixels.height
  c.getContext('2d')!.putImageData(pixels, 0, 0)
  return c.toDataURL('image/png')
}

/**
 * 貼り付け（Cmd/Ctrl+V）・ドラッグ＆ドロップ・ファイル選択で画像を読み込む。
 * プロジェクトファイル（.plotpick）が来たら中身のテキストを onProject に渡す。
 * onProject が埋め込み画像（data URL）を返したら、それを読み込む。
 * PDF が来たら onPdf に渡す（ページと範囲を選んでもらってから、画像として loadFile し直す）
 */
export function useImageInput(handlers: {
  onProject?: (text: string) => { dataUrl: string; name: string } | null
  onPdf?: (file: File) => void
}) {
  const [image, setImage] = useState<LoadedImage | null>(null)
  const handlersRef = useRef(handlers)
  useEffect(() => {
    handlersRef.current = handlers
  })

  /** URL（object URL / data URL）の画像を読み込む */
  const loadUrl = useCallback((url: string, name: string, revoke: boolean) => {
    const img = new Image()
    img.onload = () => {
      const pixels = readPixels(img)
      setImage((prev) => {
        if (prev?.url.startsWith('blob:')) URL.revokeObjectURL(prev.url)
        return { url, width: img.naturalWidth, height: img.naturalHeight, name, pixels }
      })
    }
    img.onerror = () => {
      if (revoke) URL.revokeObjectURL(url)
    }
    img.src = url
  }, [])

  const loadFile = useCallback(
    (file: File) => {
      if (isProjectFileName(file.name) || file.type === 'application/json') {
        void file.text().then((text) => {
          const embedded = handlersRef.current.onProject?.(text)
          if (embedded) loadUrl(embedded.dataUrl, embedded.name, false)
        })
        return
      }
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        handlersRef.current.onPdf?.(file)
        return
      }
      if (!file.type.startsWith('image/')) return
      loadUrl(URL.createObjectURL(file), file.name, true)
    },
    [loadUrl],
  )

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      if (file) {
        e.preventDefault()
        loadFile(file)
      }
    }
    const onDragOver = (e: DragEvent) => e.preventDefault()
    const onDrop = (e: DragEvent) => {
      e.preventDefault()
      const file = e.dataTransfer?.files[0]
      if (file) loadFile(file)
    }
    window.addEventListener('paste', onPaste)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [loadFile])

  return { image, loadFile }
}
