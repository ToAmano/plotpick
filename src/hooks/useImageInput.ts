import { useCallback, useEffect, useState } from 'react'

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

/** 貼り付け（Cmd/Ctrl+V）・ドラッグ＆ドロップ・ファイル選択で画像を読み込む */
export function useImageInput() {
  const [image, setImage] = useState<LoadedImage | null>(null)

  const loadFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const pixels = readPixels(img)
      setImage((prev) => {
        if (prev) URL.revokeObjectURL(prev.url)
        return { url, width: img.naturalWidth, height: img.naturalHeight, name: file.name, pixels }
      })
    }
    img.src = url
  }, [])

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
