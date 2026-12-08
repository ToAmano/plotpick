/**
 * 取り消し（Undo）付きの値の履歴。純粋関数のみ。
 */
export interface History<T> {
  present: T
  past: T[]
}

const LIMIT = 100

export function initHistory<T>(value: T): History<T> {
  return { present: value, past: [] }
}

/** 新しい値を確定する。値が変わらなければ履歴は積まない */
export function commit<T>(h: History<T>, next: T): History<T> {
  if (Object.is(next, h.present)) return h
  return { present: next, past: [...h.past.slice(-(LIMIT - 1)), h.present] }
}

/** 1 手戻す。戻せなければそのまま */
export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h
  return { present: h.past[h.past.length - 1], past: h.past.slice(0, -1) }
}
