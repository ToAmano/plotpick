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

export interface DecodeOptions {
  /** 画素数（幅 × 高さ）の上限。展開する前に確かめる（小さなファイルが巨大な画像に展開されるのを防ぐ） */
  maxPixels?: number
}

/** 画像のバイト列（PNG / JPEG）を RGBA のピクセルにする */
export function decodeImage(bytes: Uint8Array, opts: DecodeOptions = {}): PixelBuffer {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const max = opts.maxPixels
  const tooLarge = (w: number, h: number) => {
    if (max !== undefined && w * h > max) throw new Error(`画像が大きすぎます（${w}×${h}）。${Math.floor(max / 1e6)} メガピクセル以下にしてください`)
  }
  if (isPng(buf)) {
    // IHDR（先頭 8 バイトの署名の直後）に幅と高さがある
    if (buf.length >= 24) tooLarge(buf.readUInt32BE(16), buf.readUInt32BE(20))
    const png = PNG.sync.read(buf)
    return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) }
  }
  if (isJpeg(buf)) {
    const img = jpeg.decode(buf, {
      useTArray: true,
      formatAsRGBA: true,
      ...(max !== undefined && { maxResolutionInMP: max / 1e6, maxMemoryUsageInMB: Math.ceil((max * 8) / 1e6) + 64 }),
    })
    return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) }
  }
  throw new Error('PNG か JPEG の画像だけを読み込めます')
}

/** 画像ファイル（パス）またはバイト列を読み込む */
export async function loadImage(source: string | Uint8Array, opts?: DecodeOptions): Promise<PixelBuffer> {
  return decodeImage(typeof source === 'string' ? await readFile(source) : source, opts)
}
