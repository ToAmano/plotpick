/**
 * Node 専用: 画像ファイル（PNG / JPEG）を読み込んで PixelBuffer にする。
 * ブラウザのバンドルに含めないよう、`@plotpick/core/node` として別に公開する。
 */
import { readFile } from 'node:fs/promises'
import jpeg from 'jpeg-js'
import { PNG } from 'pngjs'
import type { PixelBuffer } from './extract.ts'

const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8

/** 画像のバイト列（PNG / JPEG）を RGBA のピクセルにする */
export function decodeImage(bytes: Uint8Array): PixelBuffer {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (isPng(buf)) {
    const png = PNG.sync.read(buf)
    return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) }
  }
  if (isJpeg(buf)) {
    const img = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true })
    return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) }
  }
  throw new Error('PNG か JPEG の画像だけを読み込めます')
}

/** 画像ファイル（パス）またはバイト列を読み込む */
export async function loadImage(source: string | Uint8Array): Promise<PixelBuffer> {
  return decodeImage(typeof source === 'string' ? await readFile(source) : source)
}
