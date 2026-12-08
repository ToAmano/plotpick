import { useState } from 'react'
import { SERIES_COLORS, type Series } from '../core/series'

interface Props {
  series: Series[]
  activeId: string
  onSelect: (id: string) => void
  onAdd: () => void
  onRename: (id: string, name: string) => void
  onRemove: (id: string) => void
}

/**
 * 系列の切り替え・追加・名前変更・削除。
 * 抽出や点の追加・削除は、ここで選んでいる系列に対して行われる。
 */
export function SeriesBar({ series, activeId, onSelect, onAdd, onRename, onRemove }: Props) {
  const active = series.find((s) => s.id === activeId) ?? series[0]
  return (
    <div className="series-bar">
      <div className="series-chips" role="tablist" aria-label="系列">
        {series.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={s.id === active.id}
            className={s.id === active.id ? 'series-chip active' : 'series-chip'}
            onClick={() => onSelect(s.id)}
            title={`${s.name}（${s.points.length} 点）`}
          >
            <span className="series-dot" style={{ background: SERIES_COLORS[s.color] }} />
            <span className="series-name">{s.name}</span>
            <span className="series-count">{s.points.length}</span>
          </button>
        ))}
        <button className="series-chip add" onClick={onAdd} title="新しい系列を追加">
          ＋ 系列
        </button>
      </div>
      {/* key で系列ごとに入力欄を作り直し、切り替え時に入力途中の名前が残らないようにする */}
      <SeriesNameEditor
        key={active.id}
        name={active.name}
        onCommit={(name) => onRename(active.id, name)}
        onRemove={() => onRemove(active.id)}
        canRemove={series.length > 1 || active.points.length > 0}
        removeLabel={series.length > 1 ? '系列を削除' : '点を全消去'}
      />
    </div>
  )
}

function SeriesNameEditor({
  name,
  onCommit,
  onRemove,
  canRemove,
  removeLabel,
}: {
  name: string
  onCommit: (name: string) => void
  onRemove: () => void
  canRemove: boolean
  removeLabel: string
}) {
  const [draft, setDraft] = useState(name)
  // 名前は確定時（Enter / フォーカスが外れたとき）だけ反映する。1 文字ごとに取り消し履歴を積まないため
  const commitDraft = () => {
    const v = draft.trim()
    if (v && v !== name) onCommit(v)
    else setDraft(name)
  }
  return (
    <div className="series-edit">
      <input
        type="text"
        value={draft}
        aria-label="系列名"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setDraft(name)
            ;(e.target as HTMLInputElement).blur()
          }
        }}
      />
      <button className="btn ghost" disabled={!canRemove} onClick={onRemove}>
        {removeLabel}
      </button>
    </div>
  )
}
