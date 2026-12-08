import type { DataPoint } from './calibration.ts'
import type { ErrorDataPoint } from './errorbars.ts'

export function toCsv(points: DataPoint[], header: [string, string] = ['x', 'y']): string {
  const rows = points.map((p) => `${format(p.x)},${format(p.y)}`)
  return [header.join(','), ...rows].join('\n') + '\n'
}

function format(v: number): string {
  // 有効数字 6 桁に丸め、不要な指数表記や末尾 0 を避ける
  return Number(v.toPrecision(6)).toString()
}

/** CSV のフィールドをエスケープする（区切り文字・引用符・改行を含むときだけ引用符で囲む） */
function field(s: string, delimiter = ','): string {
  return s.includes(delimiter) || /["\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export interface NamedSeries {
  name: string
  /** 誤差棒を読んだ点は yLow / yHigh（xLow / xHigh）も持つ */
  points: ErrorDataPoint[]
  /** 1 枚に複数のグラフがある図で、どのパネルの系列か。いずれかの系列にあれば panel の列を加える */
  panel?: string
}

/**
 * 複数系列を 1 つの CSV にする。
 * 系列ごとに x の値がばらばらなので、横に並べず「series,x,y」の縦長形式にする。
 * 系列が 1 つだけなら従来どおり x,y の 2 列。
 */
export function seriesToCsv(series: NamedSeries[]): string {
  return seriesToTable(series, { delimiter: ',', layout: 'long' })
}

export type ExportFormat = 'csv' | 'tsv' | 'wide-csv' | 'json'

export interface TableOptions {
  delimiter: ',' | '\t'
  /** long: series,x,y の縦長 / wide: x を揃えて系列を横に並べる */
  layout: 'long' | 'wide'
  /** wide のとき、その系列に同じ x の点がなければ前後の点から直線で補間する（範囲外は空欄） */
  interpolate?: boolean
}

/** 誤差の列（どれかの点が持っている列だけ） */
const ERROR_COLUMNS = [
  ['y_low', 'yLow'],
  ['y_high', 'yHigh'],
  ['x_low', 'xLow'],
  ['x_high', 'xHigh'],
] as const

/** 系列を表（CSV / TSV）にする */
export function seriesToTable(series: NamedSeries[], opts: TableOptions): string {
  const d = opts.delimiter
  const nonEmpty = series.filter((s) => s.points.length)
  const lines = (rows: string[][]) => rows.map((r) => r.join(d)).join('\n') + '\n'
  if (opts.layout === 'long') {
    // 誤差棒を読んだ点があれば、その列を足す（無い点は空欄）
    const errCols = ERROR_COLUMNS.filter(([, k]) => nonEmpty.some((s) => s.points.some((p) => p[k] !== undefined)))
    const errCells = (p: ErrorDataPoint) => errCols.map(([, k]) => (p[k] === undefined ? '' : format(p[k]!)))
    const header = [...errCols.map(([h]) => h)]
    const withPanel = nonEmpty.some((s) => s.panel !== undefined)
    if (withPanel) {
      return lines([
        ['panel', 'series', 'x', 'y', ...header],
        ...nonEmpty.flatMap((s) =>
          s.points.map((p) => [field(s.panel ?? '', d), field(s.name, d), format(p.x), format(p.y), ...errCells(p)]),
        ),
      ])
    }
    if (nonEmpty.length <= 1) {
      return lines([['x', 'y', ...header], ...(nonEmpty[0]?.points ?? []).map((p) => [format(p.x), format(p.y), ...errCells(p)])])
    }
    return lines([
      ['series', 'x', 'y', ...header],
      ...nonEmpty.flatMap((s) => s.points.map((p) => [field(s.name, d), format(p.x), format(p.y), ...errCells(p)])),
    ])
  }
  const withPanel = nonEmpty.some((s) => s.panel !== undefined)
  const xs = mergeXs(nonEmpty)
  const columns = nonEmpty.map((s) => valuesAt(s.points, xs, !!opts.interpolate))
  return lines([
    ['x', ...nonEmpty.map((s) => field(withPanel ? `${s.panel ?? ''}: ${s.name}` : s.name, d))],
    ...xs.map((x, i) => [format(x), ...columns.map((c) => (c[i] === null ? '' : format(c[i]!)))]),
  ])
}

/** 全系列の x を小さい順にまとめる（6 桁で同じになる x は 1 つにする） */
function mergeXs(series: NamedSeries[]): number[] {
  const seen = new Map<string, number>()
  for (const s of series) for (const p of s.points) if (!seen.has(format(p.x))) seen.set(format(p.x), p.x)
  return [...seen.values()].sort((a, b) => a - b)
}

/** 各 x での y。同じ x の点があればその値、なければ補間（interpolate のとき）か null */
function valuesAt(points: DataPoint[], xs: number[], interpolate: boolean): (number | null)[] {
  const sorted = [...points].sort((a, b) => a.x - b.x)
  const exact = new Map(sorted.map((p) => [format(p.x), p.y]))
  return xs.map((x) => {
    const hit = exact.get(format(x))
    if (hit !== undefined) return hit
    if (!interpolate || x < sorted[0].x || x > sorted[sorted.length - 1].x) return null
    const j = sorted.findIndex((p) => p.x > x)
    const a = sorted[j - 1]
    const b = sorted[j]
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)
  })
}

/** JSON: { series: [{ name, points: [{ x, y }] }] }（値は有効数字 6 桁） */
export function seriesToJson(series: NamedSeries[]): string {
  const round = (v: number) => Number(v.toPrecision(6))
  return (
    JSON.stringify(
      {
        series: series
          .filter((s) => s.points.length)
          .map((s) => ({
            ...(s.panel !== undefined ? { panel: s.panel } : {}),
            name: s.name,
            points: s.points.map((p) => {
              const out: ErrorDataPoint = { x: round(p.x), y: round(p.y) }
              for (const [, k] of ERROR_COLUMNS) if (p[k] !== undefined) out[k] = round(p[k]!)
              return out
            }),
          })),
      },
      null,
      2,
    ) + '\n'
  )
}

/** 形式を選んで書き出す。ファイルの拡張子と MIME も返す */
export function exportSeries(
  series: NamedSeries[],
  format: ExportFormat,
  opts: { interpolate?: boolean } = {},
): { text: string; extension: string; mime: string } {
  switch (format) {
    case 'csv':
      return { text: seriesToTable(series, { delimiter: ',', layout: 'long' }), extension: '.csv', mime: 'text/csv' }
    case 'tsv':
      return { text: seriesToTable(series, { delimiter: '\t', layout: 'long' }), extension: '.tsv', mime: 'text/tab-separated-values' }
    case 'wide-csv':
      return {
        text: seriesToTable(series, { delimiter: ',', layout: 'wide', interpolate: opts.interpolate }),
        extension: '.csv',
        mime: 'text/csv',
      }
    case 'json':
      return { text: seriesToJson(series), extension: '.json', mime: 'application/json' }
  }
}
