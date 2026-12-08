/**
 * プロジェクトファイル（.plotpick）: 作業の保存と再開。純粋関数のみ。
 * 画像は data URL で埋め込み、1 ファイルで完結させる（JSON）。
 * 形式を変えるときは VERSION を上げ、parseProject で古い形式を読み替える。
 */
import type { Pixel } from './calibration.ts'
import type { Rect } from './extract.ts'
import type { ErrorPixel } from './errorbars.ts'
import { CALIB_KEYS, type CalibKey, type Panel } from './panel.ts'
import { SERIES_COLORS, type Series } from './series.ts'

export const PROJECT_EXTENSION = '.plotpick'
const APP = 'plotpick'
/**
 * 1: 軸の設定（calibration）が 1 つ
 * 2: パネル（panels）ごとに軸の設定を持ち、系列は panelId でパネルに属する
 */
const VERSION = 2

export interface ProjectData {
  image: { name: string; dataUrl: string }
  /** パネル（軸の設定）。1 つ以上 */
  panels: Panel[]
  activePanelId: string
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
  const s: Series = {
    id: v.id,
    name: v.name,
    color,
    points: v.points.map((p) => {
      const out: ErrorPixel = { x: p.x, y: p.y }
      for (const k of ['errTop', 'errBottom', 'errLeft', 'errRight'] as const) {
        const e = (p as unknown as Json)[k]
        if (isNum(e)) out[k] = e
      }
      return out
    }),
  }
  if (typeof v.panelId === 'string') s.panelId = v.panelId
  return s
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

  // 版 1 は軸の設定が 1 つだけ（calibration）。1 つのパネルとして読み替える
  const rawPanels: unknown[] =
    raw.version < 2 ? [{ id: 'p1', name: 'a', ...(isObj(raw.calibration) ? raw.calibration : {}) }] : Array.isArray(raw.panels) ? raw.panels : []
  if (rawPanels.length === 0) invalid('panels')
  const panels = rawPanels.map(parsePanel)
  const activePanelId =
    typeof raw.activePanelId === 'string' && panels.some((p) => p.id === raw.activePanelId) ? raw.activePanelId : panels[0].id

  if (!Array.isArray(raw.series) || raw.series.length === 0) invalid('series')
  const series = raw.series.map(parseSeries).map((s) => (s.panelId && !panels.some((p) => p.id === s.panelId) ? { ...s, panelId: undefined } : s))
  const activeId = typeof raw.activeId === 'string' && series.some((s) => s.id === raw.activeId) ? raw.activeId : series[0].id
  const excludes = Array.isArray(raw.excludes) ? raw.excludes.filter(isRect) : []

  return {
    image: { name, dataUrl: image.dataUrl },
    panels,
    activePanelId,
    series,
    activeId,
    excludes,
    restrictToAxes: raw.restrictToAxes !== false,
  }
}

function parsePanel(v: unknown, i: number): Panel {
  if (!isObj(v) || !isObj(v.points) || !isObj(v.values)) invalid(`panels[${i}]`)
  const points: Partial<Record<CalibKey, Pixel>> = {}
  const values = { x1: '', x2: '', y1: '', y2: '' }
  for (const k of CALIB_KEYS) {
    const p = v.points[k]
    if (p !== undefined && p !== null) {
      if (!isPixel(p)) invalid(`panels[${i}].points.${k}`)
      points[k] = { x: p.x, y: p.y }
    }
    const val = v.values[k]
    if (typeof val === 'string') values[k] = val
    else if (isNum(val)) values[k] = String(val)
  }
  return {
    id: typeof v.id === 'string' ? v.id : `p${i + 1}`,
    name: typeof v.name === 'string' ? v.name : String.fromCharCode(97 + (i % 26)),
    points,
    values,
    logX: v.logX === true,
    logY: v.logY === true,
  }
}

/** ファイル名がプロジェクトファイルらしいか（拡張子で判定） */
export const isProjectFileName = (name: string) => name.toLowerCase().endsWith(PROJECT_EXTENSION)
