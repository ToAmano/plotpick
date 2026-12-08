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
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={restrictToAxes} onChange={(e) => onRestrictChange(e.target.checked)} />
        軸の範囲内だけを対象にする
      </label>

      <div className="field">
        <span className="field-label">
          除外する範囲（軸の内側にある凡例など）
          {excludeCount > 0 && <span className="value">{excludeCount} 個</span>}
        </span>
        <div className="color-row">
          <button className={drawingExclude ? 'btn primary' : 'btn'} onClick={onToggleDrawExclude}>
            {drawingExclude ? '画像上をドラッグ…' : '＋ 範囲を追加'}
          </button>
          {excludeCount > 0 && (
            <button className="btn ghost" onClick={onClearExcludes}>
              クリア
            </button>
          )}
        </div>
      </div>
    </>
  )
}
