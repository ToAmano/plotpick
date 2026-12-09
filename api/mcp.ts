/**
 * リモート MCP サーバー: https://plotpick-app.vercel.app/api/mcp
 * 中身は packages/mcp（http.ts）。ビルド済みの dist を使う（ルートの build で作られる）。
 */
import { handleMcpRequest } from '@plotpick/mcp/http'

export const POST = handleMcpRequest
export const GET = handleMcpRequest
export const DELETE = handleMcpRequest
export const OPTIONS = handleMcpRequest
