/**
 * 画面に表示する文言。英語（en）を基準にし、日本語（ja）は同じ型を満たす必要がある（訳し漏れは型エラーになる）。
 * 数値などを埋め込む文言は関数にする。太字などの装飾を含むものは ReactNode を返す。
 */
import type { ReactNode } from 'react'
import type { ProjectErrorCode } from '../core/project'

export type Lang = 'en' | 'ja'
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'EN' },
  { id: 'ja', label: '日本語' },
]

type CalibKey = 'x1' | 'x2' | 'y1' | 'y2'
export type CalibErrorCode = 'collinear' | 'logNonPositive' | 'sameX' | 'sameY'

const b = (n: number) => <strong>{n}</strong>

export const en = {
  language: 'Language',
  openImage: 'Open',
  openTitle: 'Open an image or a PlotPick project (.plotpick)',
  saveProject: 'Save project',
  saveProjectTitle: 'Save the image, axes and points to a .plotpick file to continue later',
  projectError: {
    notProject: 'This is not a PlotPick project file',
    newerVersion: 'This project was saved by a newer version of PlotPick',
    invalid: 'The project file is damaged and couldn’t be opened',
  } satisfies Record<ProjectErrorCode, string>,
  emptyTitle: 'Paste (⌘V) or drop a chart image',
  emptySub: 'PNG, JPEG, screenshots and PlotPick projects (.plotpick)',
  imageAlt: 'Chart image',

  // 1. 軸の設定
  stepCalibrate: '1. Set axes',
  stepCollect: '2. Get points',
  loadImageFirst: 'Load an image first',
  clickCalib: (label: string, hint: string) => `Click ${label} on the image: ${hint}`,
  calibHint: {
    x1: 'a point on the X axis with a known value (left)',
    x2: 'a point on the X axis with a known value (right)',
    y1: 'a point on the Y axis with a known value (bottom)',
    y2: 'a point on the Y axis with a known value (top)',
  } satisfies Record<CalibKey, string>,
  enterValues: 'Enter the value of each point',
  axesDetected: 'Axes detected. Enter the value at each red mark.',
  snapNote: 'When you re-place a point, it snaps to the faint circles (detected ticks).',
  axesNotDetected: 'Couldn’t detect the axes automatically, so place the points by clicking.',
  redetect: 'Detect axes again',
  valuePlaceholder: 'Value',
  replacePoint: 'Re-place',
  logX: 'Log X axis',
  logY: 'Log Y axis',
  calibError: {
    collinear: 'The calibration points are on one line or overlap',
    logNonPositive: 'Values on a log axis must be positive',
    sameX: 'X1 and X2 have the same value',
    sameY: 'Y1 and Y2 have the same value',
  } satisfies Record<CalibErrorCode, string>,
  goCollect: 'Continue to points →',

  // 2. 点の取得
  methodColor: 'Auto (color)',
  methodShape: 'Auto (shape)',
  methodManual: 'Manual',
  manualHint: 'Click the chart to add a point. Click an existing point to delete it, or drag it to move it.',
  noPoints: 'No points yet',
  copy: 'Copy',
  copyTitle: 'Copy x,y of the selected series',
  copied: (name: string) => `Copied “${name}”`,
  saveCsv: 'Save CSV',
  saveCsvAll: 'Save CSV (all series)',
  saveTitleAll: 'Save all series as series,x,y',
  saveTitleOne: 'Save as x,y',
  clearAll: 'Clear all',
  undo: 'Undo',
  extracted: (name: string, n: number) => `Extracted ${n} points into “${name}”`,
  lineNotFound: 'No line found. Click on a line.',
  pointTip: (n: number) => `#${n} · click to delete, drag to move`,

  // 系列
  seriesBase: 'Series',
  seriesList: 'Series',
  seriesTitle: (name: string, n: number) => `${name} (${n} points)`,
  addSeries: '+ Series',
  addSeriesTitle: 'Add a new series',
  seriesName: 'Series name',
  removeSeries: 'Delete series',
  clearPoints: 'Clear points',

  // 自動（色）
  chartType: 'Chart type',
  autoDetected: 'auto-detected',
  kindLine: 'Line',
  kindScatter: 'Scatter (markers)',
  lineColor: 'Line color',
  markerColor: 'Marker color',
  clickOnImage: (isLine: boolean) => `Click a ${isLine ? 'line' : 'marker'} on the image…`,
  eyedropper: 'Eyedropper',
  colorInput: 'Set color directly',
  tolerance: 'Tolerance',
  auto: 'auto',
  pointSpacing: 'Point spacing',
  minSize: 'Minimum size (smaller blobs are ignored)',
  pickColorPrompt: (isLine: boolean) => `Pick the ${isLine ? 'line' : 'marker'} color with the eyedropper`,
  matchedPixels: (n: string): ReactNode => <>Matched pixels <strong>{n}</strong></>,
  markerCandidates: (n: number): ReactNode => <> · marker candidates {b(n)}</>,
  dimmedNote: 'Unmatched areas are dimmed',
  extract: 'Extract',

  // 対象範囲
  restrictToAxes: 'Only search within the axes',
  excludeAreas: 'Excluded areas (e.g. a legend inside the axes)',
  excludeCount: (n: number) => `${n}`,
  dragOnImage: 'Drag on the image…',
  addArea: '+ Add area',
  clear: 'Clear',

  // 自動（形）
  findWhat: 'Find',
  kindMarkers: 'Markers',
  markerHint: 'Click one marker to find all markers of the same shape. Pick one that doesn’t overlap others.',
  sampleMarker: 'Sample marker',
  clickMarker: 'Click a marker on the image…',
  repick: 'Pick again',
  pickSample: 'Pick sample',
  sampleTitle: 'Selected sample (the circle shows the area recognized as the marker)',
  threshold: 'Match threshold (higher = stricter)',
  sampleHintEmpty: 'After you pick a sample, matches appear as dashed circles on the image',
  candidates: (n: number): ReactNode => <>{b(n)} matches (dashed circles on the image)</>,
  traceHint:
    'Click a line to trace it in both directions, passing through markers and crossings. If it stops, click further along to add a segment.',
  tracedLine: 'Traced line',
  segments: (n: number) => `${n} ${n === 1 ? 'segment' : 'segments'}`,
  clickLineActive: 'Click a line… (press again to finish)',
  addSegment: '+ Add segment',
  clickLine: 'Click a line',
  traceSpacing: 'Point spacing (along the line)',
  tracedHint: 'Traced lines are shown in orange on the image',
  pointsToExtract: (n: number): ReactNode => <>Points to extract: {b(n)}</>,
}

export type Messages = typeof en

export const ja: Messages = {
  language: '言語',
  openImage: '開く',
  openTitle: '画像または PlotPick のプロジェクト（.plotpick）を開く',
  saveProject: 'プロジェクトを保存',
  saveProjectTitle: '画像・軸・点を .plotpick ファイルに保存し、後から続きを再開できるようにする',
  projectError: {
    notProject: 'PlotPick のプロジェクトファイルではありません',
    newerVersion: '新しいバージョンの PlotPick で保存されたファイルです',
    invalid: 'プロジェクトファイルが壊れているため開けませんでした',
  },
  emptyTitle: 'グラフ画像を貼り付け（⌘V）またはドロップ',
  emptySub: 'PNG / JPEG / スクリーンショット / PlotPick のプロジェクト（.plotpick）に対応',
  imageAlt: 'グラフ画像',

  stepCalibrate: '1. 軸を設定',
  stepCollect: '2. 点を取得',
  loadImageFirst: 'まず画像を読み込んでください',
  clickCalib: (label, hint) => `画像上で ${label} をクリック：${hint}`,
  calibHint: {
    x1: 'X 軸上の値がわかる点（左側）',
    x2: 'X 軸上の値がわかる点（右側）',
    y1: 'Y 軸上の値がわかる点（下側）',
    y2: 'Y 軸上の値がわかる点（上側）',
  },
  enterValues: '各点の値を入力してください',
  axesDetected: '軸を自動で検出しました。赤い印の位置の値を入力してください',
  snapNote: '「置き直す」で位置を直すと、薄い丸（検出した目盛り）に吸い付きます。',
  axesNotDetected: '軸を自動で検出できなかったため、点をクリックして置いてください。',
  redetect: '軸を検出し直す',
  valuePlaceholder: '値',
  replacePoint: '置き直す',
  logX: 'X 対数軸',
  logY: 'Y 対数軸',
  calibError: {
    collinear: 'キャリブレーション点が一直線上にあるか重なっています',
    logNonPositive: '対数軸の値は正である必要があります',
    sameX: 'X1 と X2 の値が同じです',
    sameY: 'Y1 と Y2 の値が同じです',
  },
  goCollect: '点の取得へ進む →',

  methodColor: '自動（色）',
  methodShape: '自動（形）',
  methodManual: '手動',
  manualHint: 'グラフ上をクリックして点を追加。既存の点はクリックで削除、ドラッグで移動',
  noPoints: 'まだ点がありません',
  copy: 'コピー',
  copyTitle: '選択中の系列の x,y をコピー',
  copied: (name) => `「${name}」をコピーしました`,
  saveCsv: 'CSV 保存',
  saveCsvAll: 'CSV 保存（全系列）',
  saveTitleAll: '全系列を series,x,y 形式で保存',
  saveTitleOne: 'x,y 形式で保存',
  clearAll: '全消去',
  undo: '元に戻す',
  extracted: (name, n) => `「${name}」に ${n} 点を抽出しました`,
  lineNotFound: '線が見つかりませんでした。線の上をクリックしてください',
  pointTip: (n) => `#${n}・クリックで削除、ドラッグで移動`,

  seriesBase: '系列',
  seriesList: '系列',
  seriesTitle: (name, n) => `${name}（${n} 点）`,
  addSeries: '＋ 系列',
  addSeriesTitle: '新しい系列を追加',
  seriesName: '系列名',
  removeSeries: '系列を削除',
  clearPoints: '点を全消去',

  chartType: 'グラフの種類',
  autoDetected: '自動判定',
  kindLine: '線',
  kindScatter: '散布図（マーカー）',
  lineColor: '線の色',
  markerColor: 'マーカーの色',
  clickOnImage: (isLine) => `画像の${isLine ? '線' : 'マーカー'}をクリック…`,
  eyedropper: 'スポイト',
  colorInput: '色を直接指定',
  tolerance: '許容差',
  auto: '自動',
  pointSpacing: '点の間隔',
  minSize: '最小サイズ（これより小さい塊は無視）',
  pickColorPrompt: (isLine) => `スポイトで${isLine ? '線' : 'マーカー'}の色を選んでください`,
  matchedPixels: (n) => <>一致ピクセル <strong>{n}</strong></>,
  markerCandidates: (n) => <> ・ マーカー候補 {b(n)} 個</>,
  dimmedNote: '一致しない部分は薄く表示しています',
  extract: '抽出する',

  restrictToAxes: '軸の範囲内だけを対象にする',
  excludeAreas: '除外する範囲（軸の内側にある凡例など）',
  excludeCount: (n) => `${n} 個`,
  dragOnImage: '画像上をドラッグ…',
  addArea: '＋ 範囲を追加',
  clear: 'クリア',

  findWhat: '探すもの',
  kindMarkers: 'マーカー',
  markerHint:
    'マーカーを 1 つクリックすると、同じ形のものを画像全体から探します。なるべく他と重なっていないマーカーを選んでください。',
  sampleMarker: 'お手本のマーカー',
  clickMarker: '画像のマーカーをクリック…',
  repick: '選び直す',
  pickSample: 'お手本を選ぶ',
  sampleTitle: '選んだお手本（円がマーカーとして認識した範囲）',
  threshold: '一致度のしきい値（上げると厳しく、下げると緩く）',
  sampleHintEmpty: 'お手本を選ぶと、見つかった候補が画像上に点線の円で表示されます',
  candidates: (n) => <>候補 {b(n)} 個（画像上の点線の円）</>,
  traceHint:
    '線の上をクリックすると、そこから左右に線をたどります。マーカーや交差点は通り抜けます。途中で止まったら、続きの部分をクリックすると区間を足せます。',
  tracedLine: 'たどった線',
  segments: (n) => `${n} 区間`,
  clickLineActive: '線をクリック…（もう一度押して終了）',
  addSegment: '＋ 区間を足す',
  clickLine: '線をクリック',
  traceSpacing: '点の間隔（線に沿った長さ）',
  tracedHint: 'たどった線は画像上にオレンジで表示されます',
  pointsToExtract: (n) => <>抽出される点 {b(n)} 個</>,
}

export const MESSAGES: Record<Lang, Messages> = { en, ja }
