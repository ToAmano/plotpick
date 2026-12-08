/**
 * パネル: 1 枚の図に並んだ (a)(b)(c) のようなグラフ 1 つ分。パネルごとに軸（校正）を持つ。純粋関数のみ。
 * 系列は panelId でどのパネルに属するかを持つ（無ければ先頭のパネル）。
 */
import { buildTransform, type Pixel, type Transform } from './calibration.ts'
import type { Series } from './series.ts'

export type CalibKey = 'x1' | 'x2' | 'y1' | 'y2'
export const CALIB_KEYS: readonly CalibKey[] = ['x1', 'x2', 'y1', 'y2']

export interface Panel {
  id: string
  /** 既定は a, b, c, … */
  name: string
  points: Partial<Record<CalibKey, Pixel>>
  /** 入力欄の文字列のまま（入力途中の値も保持する） */
  values: Record<CalibKey, string>
  logX: boolean
  logY: boolean
}

let counter = 0
const newId = () => `p${Date.now().toString(36)}${(counter++).toString(36)}`

/** 既存のパネルと重ならない名前（a, b, c, …, z, p27, …）で新しいパネルを作る */
export function createPanel(existing: Panel[], init: Partial<Omit<Panel, 'id' | 'name'>> = {}): Panel {
  const names = new Set(existing.map((p) => p.name))
  let i = 0
  const nameAt = (k: number) => (k < 26 ? String.fromCharCode(97 + k) : `p${k + 1}`)
  while (names.has(nameAt(i))) i++
  return {
    id: newId(),
    name: nameAt(i),
    points: {},
    values: { x1: '', x2: '', y1: '', y2: '' },
    logX: false,
    logY: false,
    ...init,
  }
}

/** パネルの座標変換。校正点と値がそろっていなければ、または不正なら null */
export function panelTransform(p: Panel): Transform | null {
  if (CALIB_KEYS.some((k) => !p.points[k] || p.values[k].trim() === '' || Number.isNaN(Number(p.values[k])))) return null
  try {
    const pt = (k: CalibKey) => ({ pixel: p.points[k]!, value: Number(p.values[k]) })
    return buildTransform({ x1: pt('x1'), x2: pt('x2'), y1: pt('y1'), y2: pt('y2'), logX: p.logX, logY: p.logY })
  } catch {
    return null
  }
}

/** 系列が属するパネルの id（panelId が無い・消えたパネルなら先頭のパネル） */
export function panelOf(series: Series, panels: Panel[]): string {
  return series.panelId && panels.some((p) => p.id === series.panelId) ? series.panelId : panels[0].id
}
