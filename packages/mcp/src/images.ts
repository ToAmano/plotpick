/**
 * ツールに渡された画像（ファイルのパス・URL・data URL）を読み込む。
 *
 * - ローカル（stdio）: パス・URL・data URL のどれでもよい
 * - リモート（Vercel で公開する HTTP 版）: サーバーから手元のファイルは見えないので、URL と data URL だけ。
 *   誰でも呼べるので、大きさの上限を設け、URL は外部の公開アドレスだけを取りに行く
 */
import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { stat } from 'node:fs/promises'
import { isIP } from 'node:net'
import path from 'node:path'
import type { PixelBuffer } from '@plotpick/core'
import { decodeImage, loadImage } from '@plotpick/core/node'

export interface LoadedImage {
  img: PixelBuffer
  /** キャッシュの鍵（同じ画像なら同じ） */
  key: string
}

export type ImageReader = (source: string) => Promise<LoadedImage>

export interface ReaderOptions {
  /** ファイルのパスを受け付けるか（リモートでは false） */
  allowPaths: boolean
  /** 画像のバイト数の上限 */
  maxBytes: number
  /** 画素数の上限 */
  maxPixels?: number
  /** URL の取得を打ち切るまでの時間（ms） */
  fetchTimeout: number
}

export const LOCAL: ReaderOptions = { allowPaths: true, maxBytes: 100e6, fetchTimeout: 30_000 }
/** Vercel の 1 リクエストは 4.5MB まで。data URL（base64 で 4/3 倍）がそれに収まる大きさ */
export const REMOTE: ReaderOptions = { allowPaths: false, maxBytes: 10e6, maxPixels: 9e6, fetchTimeout: 10_000 }

const DATA_URL = /^data:image\/(png|jpe?g);base64,/i

// 同じ画像を何度も読み直さないよう、最近の数枚を持っておく
const cache = new Map<string, { version: number | string; img: PixelBuffer }>()
function remember(key: string, version: number | string, img: PixelBuffer) {
  if (cache.size > 16) cache.clear()
  cache.set(key, { version, img })
}

export function createImageReader(opts: ReaderOptions): ImageReader {
  const limits = { maxPixels: opts.maxPixels }
  return async (source) => {
    const s = source.trim()
    if (DATA_URL.test(s)) {
      const bytes = Buffer.from(s.slice(s.indexOf(',') + 1), 'base64')
      checkBytes(bytes.length, opts.maxBytes)
      const key = 'data:' + createHash('sha256').update(bytes).digest('hex')
      const hit = cache.get(key)
      if (hit) return { img: hit.img, key }
      const img = decodeImage(bytes, limits)
      remember(key, 0, img)
      return { img, key }
    }
    if (/^https?:\/\//i.test(s)) {
      // URL の中身は変わりうるので、5 分ごとに読み直す
      const key = 'url:' + s
      const version = Math.floor(Date.now() / 300_000)
      const hit = cache.get(key)
      if (hit && hit.version === version) return { img: hit.img, key }
      const img = decodeImage(await fetchImage(s, opts), limits)
      remember(key, version, img)
      return { img, key }
    }
    if (!opts.allowPaths) {
      throw new Error('Pass the image as an https:// URL or a data URL (data:image/png;base64,...). Local file paths are not available on the remote server.')
    }
    const key = path.resolve(s)
    const { mtimeMs } = await stat(key)
    const hit = cache.get(key)
    if (hit && hit.version === mtimeMs) return { img: hit.img, key }
    const img = await loadImage(key, limits)
    remember(key, mtimeMs, img)
    return { img, key }
  }
}

function checkBytes(n: number, max: number) {
  if (n > max) throw new Error(`Image is too large (${(n / 1e6).toFixed(1)} MB). The limit is ${max / 1e6} MB.`)
}

/** リダイレクトは自分でたどり、行き先ごとに公開アドレスかを確かめる */
async function fetchImage(url: string, opts: ReaderOptions): Promise<Uint8Array> {
  const signal = AbortSignal.timeout(opts.fetchTimeout)
  let current = url
  for (let hop = 0; hop <= 3; hop++) {
    const u = new URL(current)
    if (!opts.allowPaths) await assertPublic(u)
    const res = await fetch(u, { redirect: 'manual', signal, headers: { accept: 'image/png,image/jpeg,*/*;q=0.5', 'user-agent': 'PlotPick-MCP/0.1 (+https://plotpick-app.vercel.app)' } })
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel()
      current = new URL(res.headers.get('location')!, u).href
      continue
    }
    if (!res.ok) throw new Error(`Could not fetch the image: HTTP ${res.status}`)
    const declared = Number(res.headers.get('content-length') ?? 0)
    checkBytes(declared, opts.maxBytes)
    // 長さを名乗らない応答もあるので、読みながら数える
    const chunks: Uint8Array[] = []
    let total = 0
    for await (const chunk of res.body ?? []) {
      total += chunk.length
      if (total > opts.maxBytes) {
        signal.throwIfAborted()
        checkBytes(total, opts.maxBytes)
      }
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
  throw new Error('Too many redirects')
}

/** 外部の公開アドレス（http/https の既定のポート）だけを許す。サーバーの内側のアドレスを叩かせないため */
async function assertPublic(u: URL) {
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http(s) URLs are allowed')
  if (u.port && u.port !== '80' && u.port !== '443') throw new Error('Only the default http(s) ports are allowed')
  if (u.username || u.password) throw new Error('URLs with credentials are not allowed')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
  for (const { address } of addrs) {
    if (isPrivateAddress(address)) throw new Error('This URL points to a private or local address')
  }
}

export function isPrivateAddress(address: string): boolean {
  const a = address.toLowerCase()
  if (isIP(a) === 4) {
    const [p, q] = a.split('.').map(Number)
    return (
      p === 0 ||
      p === 10 ||
      p === 127 ||
      (p === 100 && q >= 64 && q <= 127) ||
      (p === 169 && q === 254) ||
      (p === 172 && q >= 16 && q <= 31) ||
      (p === 192 && q === 168) ||
      (p === 198 && (q === 18 || q === 19)) ||
      p >= 224
    )
  }
  // IPv4 を埋め込んだ IPv6（::ffff:127.0.0.1 など）
  const v4 = a.match(/(\d+\.\d+\.\d+\.\d+)$/)
  if (v4) return isPrivateAddress(v4[1])
  return a === '::' || a === '::1' || a.startsWith('fc') || a.startsWith('fd') || a.startsWith('fe80') || a.startsWith('ff') || a.startsWith('64:ff9b')
}
