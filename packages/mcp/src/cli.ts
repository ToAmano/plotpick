#!/usr/bin/env node
/** `plotpick-mcp`: PlotPick の MCP サーバーを stdio で起動する */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createServer } from './server.ts'

await createServer().connect(new StdioServerTransport())
