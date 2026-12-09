import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PNG } from 'pngjs'
import { createServer } from './server.ts'
import { handleMcpRequest } from './http.ts'
import { createImageReader, isPrivateAddress, REMOTE } from './images.ts'

/** 白地に黒い軸（目盛り・ラベル付き）と、赤い直線 y = 0.5x、青い丸のマーカー 4 つ */
function chartPng(): Buffer {
  const W = 420
  const H = 400
  const png = new PNG({ width: W, height: H })
  png.data.fill(255)
  const fill = (x0: number, y0: number, x1: number, y1: number, rgb: number[]) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = (y * W + x) * 4
        png.data.set(rgb, i)
      }
  }
  const black = [0, 0, 0]
  fill(60, 340, 360, 341, black)
  fill(60, 40, 61, 341, black)
  for (let i = 0; i <= 5; i++) {
    const x = 60 + i * 60
    const y = 340 - i * 60
    fill(x, 342, x + 1, 349, black)
    fill(52, y, 59, y + 1, black)
    fill(x - 6, 356, x + 6, 364, black)
    fill(30, y - 4, 44, y + 4, black)
  }
  for (let x = 80; x <= 340; x++) {
    const y = Math.round(340.5 - (x - 60.5) * 0.5)
    fill(x, y - 1, x, y + 1, [220, 30, 30])
  }
  // 青いマーカー: (1, 4), (2, 3), (3, 2), (4, 1)
  for (let k = 1; k <= 4; k++) {
    const cx = 60.5 + k * 60
    const cy = 340.5 - (5 - k) * 60
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y <= 25) fill(Math.round(cx + x), Math.round(cy + y), Math.round(cx + x), Math.round(cy + y), [40, 90, 230])
  }
  return PNG.sync.write(png)
}

let dir: string
let image: string
let client: Client

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'plotpick-mcp-'))
  image = path.join(dir, 'chart.png')
  await writeFile(image, chartPng())
  const [a, b] = InMemoryTransport.createLinkedPair()
  await createServer().connect(a)
  client = new Client({ name: 'test', version: '0' })
  await client.connect(b)
})

afterAll(async () => {
  await client.close()
  await rm(dir, { recursive: true, force: true })
})

type Content = { type: string; text?: string; data?: string; mimeType?: string }
const call = async (name: string, args: Record<string, unknown>) => {
  const r = (await client.callTool({ name, arguments: args })) as { content: Content[]; isError?: boolean }
  if (r.isError) return { ...r, json: null, error: r.content[0]?.text }
  return { ...r, json: r.content[0]?.type === 'text' ? JSON.parse(r.content[0].text!) : null, error: undefined }
}

describe('MCP サーバー', () => {
  it('ツールの一覧', async () => {
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['detect_axes', 'export_csv', 'extract_by_color', 'find_markers', 'inspect_colors', 'preview', 'trace_line'].sort(),
    )
  })

  it('軸を検出 → 色で線と散布図を抽出 → 確認画像 → CSV 保存', async () => {
    const axes = await call('detect_axes', { image })
    expect(axes.error).toBeUndefined()
    expect(axes.json.found).toBe(true)
    expect(axes.json.x_axis.ticks).toHaveLength(6)
    expect(axes.content[1]).toMatchObject({ type: 'image', mimeType: 'image/png' })
    const s = axes.json.suggested_calibration
    const calibration = {
      x1: { pixel: s.x1, value: 0 },
      x2: { pixel: s.x2, value: 5 },
      y1: { pixel: s.y1, value: 0 },
      y2: { pixel: s.y2, value: 5 },
    }

    const colors = await call('inspect_colors', { image, region: 'axes' })
    const hexes = colors.json.colors.map((c: { hex: string }) => c.hex)
    expect(hexes.some((h: string) => h.startsWith('#d') || h.startsWith('#e'))).toBe(true) // 赤
    expect(hexes.some((h: string) => h.startsWith('#2') || h.startsWith('#3'))).toBe(true) // 青

    const line = await call('extract_by_color', { image, calibration, color: '#dc1e1e', step: 20 })
    expect(line.json.kind).toBe('line')
    for (const p of line.json.points) expect(p.y).toBeCloseTo(p.x * 0.5, 1)

    const dots = await call('extract_by_color', { image, calibration, color: '285ae6' })
    expect(dots.json.kind).toBe('points')
    expect(dots.json.points.map((p: { x: number; y: number }) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10])).toEqual([
      [1, 4],
      [2, 3],
      [3, 2],
      [4, 1],
    ])

    const shape = await call('find_markers', { image, calibration, sample: { x: 181, y: 160 } })
    expect(shape.json.count).toBe(4)

    const pv = await call('preview', { image, series: [{ points: dots.json.points.map((p: { px: number; py: number }) => ({ x: p.px, y: p.py })) }], calibration })
    expect(pv.content[0]).toMatchObject({ type: 'image', mimeType: 'image/png' })

    const out = path.join(dir, 'out.csv')
    const csv = await call('export_csv', {
      series: [
        { name: 'line', points: line.json.points },
        { name: 'dots', points: dots.json.points },
      ],
      path: out,
    })
    expect(csv.json.saved_to).toBe(out)
    expect((await readFile(out, 'utf8')).split('\n')[0]).toBe('series,x,y')
    // 上書きは明示したときだけ
    const again = await call('export_csv', { series: [{ name: 'a', points: [{ x: 1, y: 2 }] }], path: out })
    expect(again.isError).toBe(true)
  })

  it('読めない画像はエラーとして返す', async () => {
    const r = await call('detect_axes', { image: path.join(dir, 'missing.png') })
    expect(r.isError).toBe(true)
  })
})

describe('リモート（HTTP）', () => {
  const rpc = async (method: string, params: unknown, id = 1) => {
    const res = await handleMcpRequest(
      new Request('https://example.test/api/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      }),
    )
    return { status: res.status, cors: res.headers.get('access-control-allow-origin'), body: await res.json() }
  }

  it('POST で初期化・ツール一覧・呼び出しができる（data URL）', async () => {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } })
    expect(init.status).toBe(200)
    expect(init.cors).toBe('*')
    expect(init.body.result.serverInfo.name).toBe('plotpick')

    const list = await rpc('tools/list', {})
    const tools = list.body.result.tools as { name: string; inputSchema: { properties: Record<string, unknown> } }[]
    expect(tools).toHaveLength(7)
    // リモートでは保存先のパスを受け付けない
    expect(tools.find((t) => t.name === 'export_csv')!.inputSchema.properties.path).toBeUndefined()

    const dataUrl = 'data:image/png;base64,' + chartPng().toString('base64')
    const axes = await rpc('tools/call', { name: 'detect_axes', arguments: { image: dataUrl } })
    const result = JSON.parse(axes.body.result.content[0].text)
    expect(result.found).toBe(true)
    expect(result.x_axis.ticks).toHaveLength(6)
  })

  it('ローカルのパスは受け付けない', async () => {
    const r = await rpc('tools/call', { name: 'detect_axes', arguments: { image: image } })
    expect(r.body.result.isError).toBe(true)
    expect(r.body.result.content[0].text).toMatch(/URL/)
  })

  it('POST 以外と大きすぎる本文は断る', async () => {
    expect((await handleMcpRequest(new Request('https://example.test/api/mcp'))).status).toBe(405)
    expect((await handleMcpRequest(new Request('https://example.test/api/mcp', { method: 'OPTIONS' }))).status).toBe(204)
    const big = await handleMcpRequest(
      new Request('https://example.test/api/mcp', { method: 'POST', headers: { 'content-length': '5000000' }, body: 'x' }),
    )
    expect(big.status).toBe(413)
  })

  it('内側のアドレスの URL は取りに行かない', async () => {
    const read = createImageReader(REMOTE)
    for (const url of ['http://127.0.0.1/a.png', 'http://localhost/a.png', 'http://169.254.169.254/latest', 'http://[::1]/a.png', 'http://10.0.0.1:8080/a.png', 'file:///etc/passwd'])
      await expect(read(url)).rejects.toThrow()
    expect(isPrivateAddress('192.168.1.1')).toBe(true)
    expect(isPrivateAddress('::ffff:127.0.0.1')).toBe(true)
    expect(isPrivateAddress('8.8.8.8')).toBe(false)
    expect(isPrivateAddress('2606:4700::1111')).toBe(false)
  })

  it('画素数の多すぎる画像は展開する前に断る', async () => {
    const png = new PNG({ width: 4000, height: 3000 })
    const dataUrl = 'data:image/png;base64,' + PNG.sync.write(png).toString('base64')
    await expect(createImageReader(REMOTE)(dataUrl)).rejects.toThrow(/too large|大きすぎ/)
  })
})
