/**
 * リモート MCP（Streamable HTTP）。Web 標準の Request → Response なので、Vercel Functions などでそのまま動く。
 * 状態を持たない（ツールは毎回画像を受け取る）ので、リクエストごとにサーバーを作る。
 */
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { createServer } from './server.ts'

/** Vercel の 1 リクエストの上限（4.5MB）より少し小さく */
const MAX_BODY = 4_400_000

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, authorization, mcp-session-id, mcp-protocol-version, last-event-id',
  'access-control-expose-headers': 'mcp-session-id, mcp-protocol-version',
}

const withCors = (res: Response) => {
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

const rpcError = (status: number, message: string) =>
  withCors(Response.json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }, { status }))

export async function handleMcpRequest(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }))
  // ステートレスなので、サーバーからの通知の待ち受け（GET）とセッションの終了（DELETE）は無い
  if (req.method !== 'POST') return rpcError(405, 'Method not allowed. Send MCP requests with POST.')
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) {
    return rpcError(413, 'Request too large. Pass the image as an https:// URL instead of a data URL.')
  }

  const server = createServer({ remote: true })
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  try {
    await server.connect(transport)
    return withCors(await transport.handleRequest(req))
  } catch (e) {
    console.error(e)
    return rpcError(500, 'Internal server error')
  } finally {
    // 応答は JSON で返し終わっているので、ここで閉じてよい
    void transport.close()
    void server.close()
  }
}
