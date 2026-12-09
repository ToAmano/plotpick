/**
 * PlotPick の MCP サーバー。
 * - ローカル（stdio, cli.ts）: 画像は手元のファイルから読み、外部には送らない。
 * - リモート（HTTP, api/mcp.ts）: 画像は URL か data URL で受け取る。ファイルへの保存はしない。
 * AI は画像を見て「目盛りの数値」「どの色・どの線が何の系列か」を判断し、
 * ピクセル単位の検出・抽出はこのサーバーが受け持つ。
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  detectAxesTool,
  exportCsvTool,
  extractByColorTool,
  findMarkersTool,
  inspectColorsTool,
  previewTool,
  traceLineTool,
} from './tools.ts'
import { createImageReader, REMOTE } from './images.ts'

const VERSION = '0.1.0'

const pixel = z.object({ x: z.number(), y: z.number() })
const rect = z.object({ x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number() })
const localImage = z
  .string()
  .describe('The chart image (PNG or JPEG): an absolute file path, an http(s) URL, or a data URL (data:image/png;base64,...)')
const remoteImage = z
  .string()
  .describe('The chart image (PNG or JPEG, up to 10 MB / 9 megapixels): a public https:// URL (preferred), or a data URL (data:image/png;base64,...)')
const calibPoint = z.object({
  pixel: pixel.describe('Position on the image (pixels, origin at top-left)'),
  value: z.number().describe('Data value at that position, read from the tick label'),
})
const calibration = z
  .object({
    x1: calibPoint.describe('A point on the X axis (usually the leftmost labeled tick)'),
    x2: calibPoint.describe('Another point on the X axis (usually the rightmost labeled tick)'),
    y1: calibPoint.describe('A point on the Y axis (usually the bottom labeled tick)'),
    y2: calibPoint.describe('Another point on the Y axis (usually the top labeled tick)'),
    log_x: z.boolean().optional().describe('X axis is logarithmic'),
    log_y: z.boolean().optional().describe('Y axis is logarithmic'),
  })
  .describe('Maps pixels to data values. Build it from detect_axes: use its tick positions and the tick labels you read in the image.')
const region = z
  .union([z.enum(['axes', 'full']), rect])
  .optional()
  .describe('Where to search: "axes" (default, inside the detected plot frame), "full" (whole image), or a pixel rectangle')
const exclude = z.array(rect).optional().describe('Pixel rectangles to ignore, e.g. a legend inside the plot area')

const json = (v: unknown) => ({ type: 'text' as const, text: JSON.stringify(v, null, 1) })
const png = (b: Buffer) => ({ type: 'image' as const, data: b.toString('base64'), mimeType: 'image/png' })

/** 失敗を例外ではなく、AI が読めるエラーとして返す */
async function guard<T>(f: () => Promise<T>) {
  try {
    return await f()
  } catch (e) {
    return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] }
  }
}

export interface ServerOptions {
  /** HTTP で公開するリモート版（ファイルのパスと保存を使わない） */
  remote?: boolean
}

export function createServer(opts: ServerOptions = {}): McpServer {
  const remote = !!opts.remote
  const read = remote ? createImageReader(REMOTE) : undefined
  const imagePath = remote ? remoteImage : localImage
  const server = new McpServer(
    { name: 'plotpick', version: VERSION },
    {
      instructions: [
        remote
          ? 'PlotPick extracts numeric data from chart images. Pass each image as a public https:// URL (preferred) or a data URL; local file paths are not available.'
          : 'PlotPick extracts numeric data from chart images (PNG/JPEG files on disk, URLs, or data URLs).',
        'Typical workflow:',
        '1. detect_axes(image): finds the axes and numbers the major ticks (x0, x1, ... / y0, y1, ...) on a returned image. Read the tick label values printed in the chart next to those ticks.',
        '2. Build `calibration` from two X ticks and two Y ticks (pixel position from detect_axes + the value you read). Set log_x/log_y for logarithmic axes.',
        '3. Extract: extract_by_color for colored series (use inspect_colors to get exact colors), find_markers for monochrome markers (give one marker position), trace_line for monochrome lines (give a point on the line).',
        '4. preview(image, series=[{points:[{x:px,y:py}...]}]) to visually check the extracted points; adjust and retry if needed.',
        remote ? '5. export_csv to combine series into CSV/TSV/JSON text.' : '5. export_csv to combine series and optionally save to a .csv file.',
        'All pixel coordinates use the original image (origin top-left). Use preview with a grid to read pixel positions.',
      ].join('\n'),
    },
  )

  server.registerTool(
    'detect_axes',
    {
      title: 'Detect axes and ticks',
      description:
        'Find the X/Y axes and their major ticks. Returns tick pixel positions labeled x0, x1, ... and y0, y1, ..., a suggested calibration (outermost labeled ticks), and an image with the ticks numbered so you can read the tick label values next to them. For a figure with several plots (subplots), pass `region` around one plot (including its tick labels) and use a separate calibration per plot. If found is false, place calibration points yourself using preview with a grid.',
      inputSchema: {
        image: imagePath,
        region: rect.optional().describe('Search only inside this pixel rectangle (one subplot)'),
      },
    },
    ({ image, region: r }) =>
      guard(async () => {
        const { result, png: img } = await detectAxesTool(image, r, read)
        return { content: [json(result), png(img)] }
      }),
  )

  server.registerTool(
    'inspect_colors',
    {
      title: 'List the main colors',
      description:
        'List the main non-background colors (hex, share of pixels, and one sample pixel position). Use this to pick exact series colors for extract_by_color.',
      inputSchema: { image: imagePath, region },
    },
    ({ image, region: r }) => guard(async () => ({ content: [json(await inspectColorsTool(image, r, read))] })),
  )

  server.registerTool(
    'extract_by_color',
    {
      title: 'Extract a series by color',
      description:
        'Extract one series of a given color: a line (points every `step` px along x), scatter markers (centers; overlapping markers are split), or bars (the value end of each bar: for vertical bars the top center, below-baseline bars give the bottom; stacked bars give the cumulative top of that color). The tolerance is chosen automatically to separate the color from other colors in the chart. Returns data values (x, y), image positions (px, py) and CSV.',
      inputSchema: {
        image: imagePath,
        calibration,
        color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).describe('Series color as hex, e.g. "#e8463c"'),
        kind: z.enum(['auto', 'line', 'points', 'bars']).optional().describe('auto (default) decides from the shape of matching pixels'),
        orientation: z.enum(['vertical', 'horizontal']).optional().describe('Bars: direction (default: detected)'),
        tolerance: z.number().min(1).max(200).optional().describe('Color distance tolerance (RGB). Omit to choose automatically'),
        step: z.number().min(1).max(200).optional().describe('Line: spacing between points in pixels (default 8)'),
        min_area: z.number().min(1).optional().describe('Markers: ignore blobs smaller than this (px², default 6)'),
        error_bars: z
          .enum(['y', 'x', 'both'])
          .optional()
          .describe('Markers: also read error bars of the same color (adds yLow/yHigh or xLow/xHigh). Use x/both only if the chart has horizontal error bars'),
        region,
        exclude,
      },
    },
    (input) =>
      guard(async () => {
        const r = await extractByColorTool({ ...input, color: input.color.startsWith('#') ? input.color : `#${input.color}` }, read)
        return { content: [json(r)] }
      }),
  )

  server.registerTool(
    'find_markers',
    {
      title: 'Find markers by shape',
      description:
        'For monochrome charts: give the position of one marker (within a few px of its center, preferably one not overlapping others). Finds all markers of the same shape (e.g. open circles vs filled diamonds are told apart). Raise threshold if there are false matches, lower it if markers are missed.',
      inputSchema: {
        image: imagePath,
        calibration,
        sample: pixel.describe('Pixel position of one example marker'),
        threshold: z.number().min(0.5).max(0.98).optional().describe('Match threshold (default 0.8)'),
        error_bars: z.enum(['y', 'x', 'both']).optional().describe('Also read error bars attached to each marker'),
        region,
        exclude,
      },
    },
    (input) => guard(async () => ({ content: [json(await findMarkersTool(input, read))] })),
  )

  server.registerTool(
    'trace_line',
    {
      title: 'Trace a line',
      description:
        'For monochrome charts: give one or more points on a line; it is traced in both directions, passing through markers and crossings and keeping solid vs dashed lines apart. If a trace stops early (see segments), add another seed further along. Returns points resampled every `spacing` px, sorted by x.',
      inputSchema: {
        image: imagePath,
        calibration,
        seeds: z.array(pixel).min(1).describe('Pixel positions on the line'),
        spacing: z.number().min(1).max(200).optional().describe('Spacing between output points along the line (px, default 10)'),
        region,
        exclude,
      },
    },
    (input) => guard(async () => ({ content: [json(await traceLineTool(input, read))] })),
  )

  server.registerTool(
    'preview',
    {
      title: 'Preview image with overlays',
      description:
        'Render the image with a pixel coordinate grid and optional overlays (extracted points per series as colored rings, calibration points as red crosses). Use it to read pixel positions and to check extraction results. `crop` zooms into a region.',
      inputSchema: {
        image: imagePath,
        series: z
          .array(z.object({ name: z.string().optional(), points: z.array(pixel) }))
          .optional()
          .describe('Points to draw, in image pixels (use px/py from extraction results)'),
        calibration: calibration.optional(),
        grid: z.number().min(0).optional().describe('Grid spacing in px (default 100, 0 = none)'),
        crop: rect.optional(),
      },
    },
    (input) => guard(async () => ({ content: [png(await previewTool(input, read))] })),
  )

  const exportFormat = {
    series: z.array(z.object({ name: z.string(), points: z.array(z.object({ x: z.number(), y: z.number() })) })),
    format: z.enum(['csv', 'tsv', 'wide-csv', 'json']).optional(),
    interpolate: z.boolean().optional().describe('wide-csv only: interpolate missing x values'),
  }
  const formats =
    'Combine series into a table. format: "csv" (default; one series "x,y", several "series,x,y"), "tsv" (paste into spreadsheets), "wide-csv" (x column + one column per series; set interpolate to fill missing x by linear interpolation), "json".'
  if (remote) {
    server.registerTool(
      'export_csv',
      { title: 'Export CSV', description: formats, inputSchema: exportFormat },
      (input) => guard(async () => ({ content: [json(await exportCsvTool(input))] })),
    )
  } else {
    server.registerTool(
      'export_csv',
      {
        title: 'Export CSV',
        description: `${formats} Optionally save to a file with the matching extension (.csv/.tsv/.json); refuses to overwrite unless overwrite is true.`,
        inputSchema: {
          ...exportFormat,
          path: z.string().optional().describe('Absolute path of the file to write (.csv / .tsv / .json to match the format)'),
          overwrite: z.boolean().optional(),
        },
      },
      (input) => guard(async () => ({ content: [json(await exportCsvTool(input))] })),
    )
  }

  return server
}
