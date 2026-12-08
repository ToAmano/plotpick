/**
 * プロジェクトファイル（.plotpick）: 作業の保存と再開。純粋関数のみ。
 * 画像は data URL で埋め込み、1 ファイルで完結させる（JSON）。
 * 形式を変えるときは VERSION を上げ、parseProject で古い形式を読み替える。
 */
import type { Pixel } from './calibration.ts'
import type { Rect } from './extract.ts'
import { SERIES_COLORS, type Series } from './series.ts'

export const PROJECT_EXTENSION = '.plotpick'
const APP = 'plotpick'
const VERSION = 1

export type CalibKey = 'x1' | 'x2' | 'y1' | 'y2'
const CALIB_KEYS: CalibKey[] = ['x1', 'x2', 'y1', 'y2']

export interface ProjectData {
  image: { name: string; dataUrl: string }
  calibration: {
    points: Partial<Record<CalibKey, Pixel>>
    /** 入力欄の文字列のまま（入力途中の値も保存する） */
    values: Record<CalibKey, string>
    logX: boolean
    logY: boolean
  }
  series: Series[]
  activeId: string
  excludes: Rect[]
  restrictToAxes: boolean
}

export type ProjectErrorCode = 'notProject' | 'newerVersion' | 'invalid'

export class ProjectError extends Error {
  readonly code: ProjectErrorCode
  constructor(code: ProjectErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export function serializeProject(data: ProjectData): string {
  return JSON.stringify({ app: APP, version: VERSION, ...data })
}

// --- 読み込み時の検証（壊れたファイル・別のアプリの JSON を弾く） ---

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPixel = (v: unknown): v is Pixel => isObj(v) && isNum(v.x) && isNum(v.y)
const isRect = (v: unknown): v is Rect => isObj(v) && isNum(v.x0) && isNum(v.y0) && isNum(v.x1) && isNum(v.y1)

function invalid(what: string): never {
  throw new ProjectError('invalid', `プロジェクトファイルの ${what} が読めません`)
}

function parseSeries(v: unknown, i: number): Series {
  if (!isObj(v) || typeof v.id !== 'string' || typeof v.name !== 'string' || !Array.isArray(v.points)) {
    invalid(`series[${i}]`)
  }
  if (!v.points.every(isPixel)) invalid(`series[${i}].points`)
  const color = isNum(v.color) && v.color >= 0 && v.color < SERIES_COLORS.length ? Math.floor(v.color) : i % SERIES_COLORS.length
  return { id: v.id, name: v.name, color, points: v.points.map((p) => ({ x: p.x, y: p.y })) }
}

export function parseProject(text: string): ProjectData {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new ProjectError('notProject', 'JSON ではありません')
  }
  if (!isObj(raw) || raw.app !== APP) throw new ProjectError('notProject', 'PlotPick のプロジェクトファイルではありません')
  if (!isNum(raw.version) || raw.version > VERSION) {
    throw new ProjectError('newerVersion', '新しいバージョンの PlotPick で保存されたファイルです')
  }

  const image = raw.image
  if (!isObj(image) || typeof image.dataUrl !== 'string' || !image.dataUrl.startsWith('data:image/')) invalid('image')
  const name = typeof image.name === 'string' ? image.name : 'image.png'

  const cal = raw.calibration
  if (!isObj(cal) || !isObj(cal.points) || !isObj(cal.values)) invalid('calibration')
  const points: Partial<Record<CalibKey, Pixel>> = {}
  const values = { x1: '', x2: '', y1: '', y2: '' }
  for (const k of CALIB_KEYS) {
    const p = cal.points[k]
    if (p !== undefined && p !== null) {
      if (!isPixel(p)) invalid(`calibration.points.${k}`)
      points[k] = { x: p.x, y: p.y }
    }
    const v = cal.values[k]
    if (typeof v === 'string') values[k] = v
    else if (isNum(v)) values[k] = String(v)
  }

  if (!Array.isArray(raw.series) || raw.series.length === 0) invalid('series')
  const series = raw.series.map(parseSeries)
  const activeId = typeof raw.activeId === 'string' && series.some((s) => s.id === raw.activeId) ? raw.activeId : series[0].id
  const excludes = Array.isArray(raw.excludes) ? raw.excludes.filter(isRect) : []

  return {
    image: { name, dataUrl: image.dataUrl },
    calibration: { points, values, logX: cal.logX === true, logY: cal.logY === true },
    series,
    activeId,
    excludes,
    restrictToAxes: raw.restrictToAxes !== false,
  }
}

/** ファイル名がプロジェクトファイルらしいか（拡張子で判定） */
export const isProjectFileName = (name: string) => name.toLowerCase().endsWith(PROJECT_EXTENSION)
