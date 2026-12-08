import type { DataPoint } from './calibration.ts'

export function toCsv(points: DataPoint[], header: [string, string] = ['x', 'y']): string {
  const rows = points.map((p) => `${format(p.x)},${format(p.y)}`)
  return [header.join(','), ...rows].join('\n') + '\n'
}

function format(v: number): string {
  // 有効数字 6 桁に丸め、不要な指数表記や末尾 0 を避ける
  return Number(v.toPrecision(6)).toString()
}

/** CSV のフィールドをエスケープする（カンマ・引用符・改行を含むときだけ引用符で囲む） */
function field(s: string): string {
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * 複数系列を 1 つの CSV にする。
 * 系列ごとに x の値がばらばらなので、横に並べず「series,x,y」の縦長形式にする。
 * 系列が 1 つだけなら従来どおり x,y の 2 列。
 */
export function seriesToCsv(series: { name: string; points: DataPoint[] }[]): string {
  const nonEmpty = series.filter((s) => s.points.length)
  if (nonEmpty.length <= 1) return toCsv(nonEmpty[0]?.points ?? [])
  const rows = nonEmpty.flatMap((s) => s.points.map((p) => `${field(s.name)},${format(p.x)},${format(p.y)}`))
  return ['series,x,y', ...rows].join('\n') + '\n'
}
