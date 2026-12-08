/**
 * 系列（データ系列）の管理。純粋関数のみ。
 * 系列の一覧全体を 1 つの値として扱い、取り消し履歴（history.ts）に載せる。
 */
import type { Pixel } from './calibration.ts'
import type { ErrorPixel } from './errorbars.ts'

export interface Series {
  id: string
  name: string
  /** SERIES_COLORS の添字 */
  color: number
  /** 画像上のピクセル座標（誤差棒を読んだ点は、その端の位置も持つ） */
  points: ErrorPixel[]
  /** 属するパネル（panel.ts）。無ければ先頭のパネル */
  panelId?: string
}

/** 白背景・暗い背景のどちらでも見分けやすい色（ホバー強調の琥珀色とは別系統） */
export const SERIES_COLORS = ['#3b82f6', '#ef4444', '#22c55e', '#a855f7', '#06b6d4', '#ec4899', '#84cc16', '#a16207']

let counter = 0
const newId = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`

/** 既存の系列と重ならない名前（「<base> N」）・色で新しい系列を作る */
export function createSeries(existing: Series[], base = 'Series'): Series {
  const names = new Set(existing.map((s) => s.name))
  let n = existing.length + 1
  while (names.has(`${base} ${n}`)) n++
  const used = new Set(existing.map((s) => s.color))
  let color = 0
  while (used.has(color) && color < SERIES_COLORS.length - 1) color++
  if (used.has(color)) color = existing.length % SERIES_COLORS.length
  return { id: newId(), name: `${base} ${n}`, color, points: [] }
}

/** 指定した系列の点を更新する。点が変わらなければ同じ配列を返す（履歴を積まないため） */
export function updateSeriesPoints(list: Series[], id: string, f: (ps: Pixel[]) => Pixel[]): Series[] {
  let changed = false
  const next = list.map((s) => {
    if (s.id !== id) return s
    const points = f(s.points)
    if (points === s.points) return s
    changed = true
    return { ...s, points }
  })
  return changed ? next : list
}

export function renameSeries(list: Series[], id: string, name: string): Series[] {
  return list.map((s) => (s.id === id ? { ...s, name } : s))
}

/** 系列を削除する。最後の 1 つは消さずに空にする（常に 1 つは系列がある状態を保つ） */
export function removeSeries(list: Series[], id: string): Series[] {
  if (list.length <= 1) return list.map((s) => ({ ...s, points: [] }))
  return list.filter((s) => s.id !== id)
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')

/**
 * 言語を切り替えたとき、自動で付けた名前（「Series 2」「系列 2」）だけを新しい言語の名前に付け替える。
 * 利用者が付けた名前はそのまま。変更がなければ同じ配列を返す。
 */
export function relabelDefaultNames(list: Series[], bases: string[], base: string): Series[] {
  const pattern = new RegExp(`^(?:${bases.map(escapeRegExp).join('|')}) (\\d+)$`)
  let changed = false
  const next = list.map((s) => {
    const m = pattern.exec(s.name)
    if (!m || s.name === `${base} ${m[1]}`) return s
    changed = true
    return { ...s, name: `${base} ${m[1]}` }
  })
  return changed ? next : list
}
