import { useState } from 'react'
import type { Panel } from '@plotpick/core'
import { useI18n } from '../i18n/context'

interface Props {
  panels: Panel[]
  activeId: string
  /** 軸の設定が済んでいるパネル */
  calibrated: (p: Panel) => boolean
  onSelect: (id: string) => void
  /** 省略時は切り替えだけの簡易表示（点の取得中など） */
  onAdd?: () => void
  onRename?: (id: string, name: string) => void
  onRemove?: (id: string) => void
  /** 範囲をドラッグして、その中で軸を検出する */
  onDetectArea?: () => void
  detecting?: boolean
}

/**
 * パネル（1 枚の図に並んだグラフ）の切り替え・追加・名前変更・削除。
 * 軸の設定はパネルごと。系列は、選んでいるパネルに属する。
 */
export function PanelBar({ panels, activeId, calibrated, onSelect, onAdd, onRename, onRemove, onDetectArea, detecting }: Props) {
  const { t } = useI18n()
  const active = panels.find((p) => p.id === activeId) ?? panels[0]
  return (
    <div className="series-bar panel-bar">
      <div className="series-chips" role="tablist" aria-label={t.panelList}>
        {panels.map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={p.id === active.id}
            className={p.id === active.id ? 'series-chip active' : 'series-chip'}
            onClick={() => onSelect(p.id)}
          >
            <span className="series-name">{t.panelLabel(p.name)}</span>
            {calibrated(p) && <span className="series-count">✓</span>}
          </button>
        ))}
        {onAdd && (
          <button className="series-chip add" onClick={onAdd} title={t.addPanelTitle}>
            {t.addPanel}
          </button>
        )}
      </div>
      {onRename && (
        <PanelEditor
          key={active.id}
          name={active.name}
          onCommit={(name) => onRename(active.id, name)}
          onRemove={panels.length > 1 && onRemove ? () => onRemove(active.id) : undefined}
          onDetectArea={onDetectArea}
          detecting={detecting}
        />
      )}
    </div>
  )
}

function PanelEditor({
  name,
  onCommit,
  onRemove,
  onDetectArea,
  detecting,
}: {
  name: string
  onCommit: (name: string) => void
  onRemove?: () => void
  onDetectArea?: () => void
  detecting?: boolean
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(name)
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
        aria-label={t.panelName}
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
      {onDetectArea && (
        <button className={detecting ? 'btn primary' : 'btn'} onClick={onDetectArea} title={t.detectAreaTitle}>
          {detecting ? t.dragPanelArea : t.detectArea}
        </button>
      )}
      {onRemove && (
        <button className="btn ghost" onClick={onRemove}>
          {t.removePanel}
        </button>
      )}
    </div>
  )
}
