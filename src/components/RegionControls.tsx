import { useI18n } from '../i18n/context'

interface Props {
  restrictToAxes: boolean
  onRestrictChange: (v: boolean) => void
  excludeCount: number
  drawingExclude: boolean
  onToggleDrawExclude: () => void
  onClearExcludes: () => void
}

/** 自動抽出の対象範囲（軸の範囲内に限るか・除外する範囲）。色・形の両方で共有する */
export function RegionControls({
  restrictToAxes,
  onRestrictChange,
  excludeCount,
  drawingExclude,
  onToggleDrawExclude,
  onClearExcludes,
}: Props) {
  const { t } = useI18n()
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={restrictToAxes} onChange={(e) => onRestrictChange(e.target.checked)} />
        {t.restrictToAxes}
      </label>

      <div className="field">
        <span className="field-label">
          {t.excludeAreas}
          {excludeCount > 0 && <span className="value">{t.excludeCount(excludeCount)}</span>}
        </span>
        <div className="color-row">
          <button className={drawingExclude ? 'btn primary' : 'btn'} onClick={onToggleDrawExclude}>
            {drawingExclude ? t.dragOnImage : t.addArea}
          </button>
          {excludeCount > 0 && (
            <button className="btn ghost" onClick={onClearExcludes}>
              {t.clear}
            </button>
          )}
        </div>
      </div>
    </>
  )
}
