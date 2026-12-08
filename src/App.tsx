import { useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import {
  backgroundColor,
  buildTemplate,
  buildTransform,
  CalibrationError,
  classifyMask,
  colorMask,
  commit,
  createPanel,
  createSeries,
  detectAxes,
  type DetectedAxes,
  detectBars,
  detectMarkers,
  type ErrorPixel,
  hasErrorBars,
  measureErrorBars,
  toErrorDataPoint,
  findPeaks,
  type History,
  initHistory,
  inkMap,
  looksLikeBars,
  type Mask,
  matchTemplate,
  type Panel,
  panelOf,
  panelTransform,
  parseProject,
  type Pixel,
  PROJECT_EXTENSION,
  type ProjectData,
  ProjectError,
  type Rect,
  relabelDefaultNames,
  removeSeries,
  renameSeries,
  resamplePath,
  type RGB,
  sampleColor,
  serializeProject,
  type Series,
  SERIES_COLORS,
  exportSeries,
  type ExportFormat,
  suggestTolerance,
  type Template,
  traceFromSeed,
  traceLine,
  type Transform,
  undo,
  updateSeriesPoints,
} from '@plotpick/core'
import { SeriesBar } from './components/SeriesBar'
import { ZoomStage } from './components/ZoomStage'
import { PdfPicker } from './components/PdfPicker'
import { PanelBar } from './components/PanelBar'
import { ErrorBarSelect, type ErrorBarMode } from './components/ErrorBarSelect'
import { useI18n } from './i18n/context'
import { LANGS, MESSAGES } from './i18n/messages'
import { platform } from './platform'
import { PlotCanvas, type Marker } from './components/PlotCanvas'
import { imageToDataUrl, useImageInput } from './hooks/useImageInput'
import { AutoExtractPanel, type AutoExtractSettings } from './components/AutoExtractPanel'
import { ShapeExtractPanel, type ShapeKind } from './components/ShapeExtractPanel'
import { RegionControls } from './components/RegionControls'

/**
 * プレビュー用レイヤー: 一致したピクセルは元の色のまま、それ以外は画像の背景色で薄める。
 * 「抽出対象だけが浮かび上がる」見え方になる（白背景でも暗い背景でも自然に見える）。
 */
function maskPreviewDataUrl(mask: Mask, source: ImageData, bg: RGB): string {
  const c = document.createElement('canvas')
  c.width = mask.width
  c.height = mask.height
  const ctx = c.getContext('2d')!
  const out = ctx.createImageData(mask.width, mask.height)
  const src = source.data
  const dst = out.data
  for (let i = 0; i < mask.data.length; i++) {
    const p = i * 4
    if (mask.data[i]) {
      dst[p] = src[p]
      dst[p + 1] = src[p + 1]
      dst[p + 2] = src[p + 2]
      dst[p + 3] = 255
    } else {
      dst[p] = bg.r
      dst[p + 1] = bg.g
      dst[p + 2] = bg.b
      dst[p + 3] = 220
    }
  }
  ctx.putImageData(out, 0, 0)
  return c.toDataURL()
}

const CALIB_KEYS = ['x1', 'x2', 'y1', 'y2'] as const
type CalibKey = (typeof CALIB_KEYS)[number]
const CALIB_LABEL: Record<CalibKey, string> = { x1: 'X1', x2: 'X2', y1: 'Y1', y2: 'Y2' }

type Mode = 'calibrate' | 'collect'

const EXPORT_FORMATS: ExportFormat[] = ['csv', 'tsv', 'wide-csv', 'json']

/** 校正点の候補になる目盛りの位置（X1/X2 は X 軸の目盛り、Y1/Y2 は Y 軸の目盛り） */
function tickCandidates(axes: DetectedAxes, key: CalibKey): Pixel[] {
  return key === 'x1' || key === 'x2'
    ? axes.x.ticks.map((x) => ({ x, y: axes.x.at }))
    : axes.y.ticks.map((y) => ({ x: axes.y.at, y }))
}

export default function App() {
  const { t, lang, setLang } = useI18n()
  const [toast, setToast] = useState<string | null>(null)
  const flash = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 1800)
  }
  /** 読み込み中のプロジェクト。画像の読み込みが終わったら、下のリセット処理の代わりにこの状態を復元する */
  const [pendingProject, setPendingProject] = useState<ProjectData | null>(null)
  /** 開いた PDF（ページと範囲を選んでいる間） */
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const { image, loadFile } = useImageInput({
    onProject: (text) => {
      try {
        const project = parseProject(text)
        setPendingProject(project)
        return project.image
      } catch (e) {
        if (e instanceof ProjectError) {
          flash(t.projectError[e.code])
          return null
        }
        throw e
      }
    },
    onPdf: setPdfFile,
  })
  const [mode, setMode] = useState<Mode>('calibrate')
  // パネル（1 枚の図に並んだグラフ）ごとの軸の設定。下の calibPx などは選択中のパネルのもの
  const [panels, setPanels] = useState<Panel[]>(() => [createPanel([])])
  const [activePanelId, setActivePanelId] = useState(() => panels[0].id)
  const panel = panels.find((p) => p.id === activePanelId) ?? panels[0]
  const updatePanel = (f: (p: Panel) => Panel) => setPanels((ps) => ps.map((p) => (p.id === panel.id ? f(p) : p)))
  const calibPx = panel.points
  const calibVal = panel.values
  const logX = panel.logX
  const logY = panel.logY
  const setCalibPx = (v: SetStateAction<Panel['points']>) =>
    updatePanel((p) => ({ ...p, points: typeof v === 'function' ? v(p.points) : v }))
  const setCalibVal = (v: SetStateAction<Panel['values']>) =>
    updatePanel((p) => ({ ...p, values: typeof v === 'function' ? v(p.values) : v }))
  const setLogX = (v: boolean) => updatePanel((p) => ({ ...p, logX: v }))
  const setLogY = (v: boolean) => updatePanel((p) => ({ ...p, logY: v }))
  // 系列ごとの点（系列の追加・削除・名前変更も含めて取り消せるよう、一覧全体を履歴に載せる）
  const [seriesHistory, setSeriesHistory] = useState<History<Series[]>>(() => initHistory([createSeries([], t.seriesBase)]))
  const seriesList = seriesHistory.present
  const [activeId, setActiveId] = useState(() => seriesList[0].id)
  /** 選択中のパネルに属する系列 */
  const panelSeries = seriesList.filter((s) => panelOf(s, panels) === panel.id)
  // パネルに系列が 1 つもない（追加した直後・取り消しで消えた）ときは、空の系列を用意する
  if (panelSeries.length === 0) {
    setSeriesHistory((h) =>
      h.present.some((s) => panelOf(s, panels) === panel.id)
        ? h
        : { ...h, present: [...h.present, { ...createSeries(h.present, t.seriesBase), panelId: panel.id }] },
    )
  }
  // 取り消しで選択中の系列が消えた・別のパネルの系列だった場合は、パネルの先頭の系列にする
  const active = panelSeries.find((s) => s.id === activeId) ?? panelSeries[0] ?? seriesList[0]
  const points = active.points
  /** 選択中の系列の点を更新する */
  const updatePoints = (f: (ps: Pixel[]) => Pixel[]) =>
    setSeriesHistory((h) => commit(h, updateSeriesPoints(h.present, active.id, f)))
  const updateSeriesList = (f: (list: Series[]) => Series[]) => setSeriesHistory((h) => commit(h, f(h.present)))
  const undoPoints = () => setSeriesHistory(undo)
  const removePoint = (i: number) => updatePoints((ps) => ps.filter((_, j) => j !== i))

  /** ホバー中の点（一覧 ⇔ 画像で連動して強調表示する） */
  const [hovered, setHovered] = useState<{ index: number; from: 'table' | 'canvas' } | null>(null)
  const hoveredIndex = hovered?.index ?? null
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([])

  // 画像側でホバーしたら、一覧の該当行を見える位置までスクロールする
  useEffect(() => {
    if (hovered?.from === 'canvas') rowRefs.current[hovered.index]?.scrollIntoView({ block: 'nearest' })
  }, [hovered])
  const [method, setMethod] = useState<'manual' | 'auto' | 'shape'>('auto')
  // 形（お手本）で探すモード
  const [shape, setShape] = useState<{ template: Template; center: Pixel } | null>(null)
  const [shapeThreshold, setShapeThreshold] = useState(0.8)
  const [shapeKind, setShapeKind] = useState<ShapeKind>('markers')
  /** 線のたどり: たどった区間（クリックするたびに足していく） */
  const [traces, setTraces] = useState<Pixel[][]>([])
  const [traceSpacing, setTraceSpacing] = useState(10)
  const [picking, setPicking] = useState(false)
  const [auto, setAuto] = useState<AutoExtractSettings>({
    kind: 'line',
    kindAuto: false,
    color: null,
    tolerance: 60,
    step: 8,
    minArea: 6,
    barOrientation: 'vertical',
    restrictToAxes: true,
  })
  const [excludes, setExcludes] = useState<Rect[]>([])
  const [exportFormat, setExportFormat] = useState<ExportFormat>('csv')
  const [interpolate, setInterpolate] = useState(false)
  /** 散布図・マーカーの抽出で誤差棒も読むか */
  const [errorBars, setErrorBars] = useState<ErrorBarMode>('off')
  /** パネルごとに自動検出した軸（見つからなければ null） */
  const [axesByPanel, setAxesByPanel] = useState<Record<string, DetectedAxes | null>>({})
  const axes = axesByPanel[panel.id] ?? null
  /** パネルの軸を検出する範囲をドラッグしている間 */
  const [drawingPanel, setDrawingPanel] = useState(false)
  const [drawingExclude, setDrawingExclude] = useState(false)

  // 新しい画像が来たら最初からやり直す（レンダー中に差分を検知してリセット）
  // （URL ではなく読み込みごとに作られるオブジェクトで比べる。同じプロジェクトを開き直したときも復元するため）
  const [prevImage, setPrevImage] = useState(image)
  if (image !== prevImage) {
    setPrevImage(image)
    // 軸を自動で検出しておく（新しい画像なら校正点の候補を置き、プロジェクトなら目盛りの表示と吸い付きに使う）
    const found = image ? detectAxes(inkMap(image.pixels, backgroundColor(image.pixels))) : null
    const project = pendingProject && image?.url === pendingProject.image.dataUrl ? pendingProject : null
    if (project) {
      // プロジェクトファイルの状態を復元する
      setPendingProject(null)
      setPanels(project.panels)
      setActivePanelId(project.activePanelId)
      // 画像全体で検出した軸は、パネルが 1 つのときだけ使う（複数なら範囲を指定して検出し直す）
      setAxesByPanel(project.panels.length === 1 ? { [project.panels[0].id]: found } : {})
      setSeriesHistory(initHistory(project.series))
      setActiveId(project.activeId)
      setExcludes(project.excludes)
      setAuto((a) => ({ ...a, color: null, restrictToAxes: project.restrictToAxes }))
      const current = project.panels.find((p) => p.id === project.activePanelId) ?? project.panels[0]
      setMode(panelTransform(current) ? 'collect' : 'calibrate')
    } else {
      setMode('calibrate')
      const first = createPanel([], { points: found ? { ...found.points } : {} })
      setPanels([first])
      setActivePanelId(first.id)
      setAxesByPanel({ [first.id]: found })
      const s = createSeries([], t.seriesBase)
      setSeriesHistory(initHistory([s]))
      setActiveId(s.id)
      setAuto((a) => ({ ...a, color: null }))
      setExcludes([])
    }
    setDrawingPanel(false)
    setHovered(null)
    setPicking(false)
    setDrawingExclude(false)
    setShape(null)
    setTraces([])
  }

  /** 今の作業をプロジェクトファイルとして保存する */
  const saveProject = () => {
    if (!image) return
    const data: ProjectData = {
      image: { name: image.name, dataUrl: image.url.startsWith('data:') ? image.url : imageToDataUrl(image.pixels) },
      panels,
      activePanelId: panel.id,
      series: seriesList,
      activeId: active.id,
      excludes,
      restrictToAxes: auto.restrictToAxes,
    }
    const base = image.name.replace(/\.[^.]+$/, '') || 'plot'
    void platform.saveTextFile(base + PROJECT_EXTENSION, serializeProject(data), 'application/json')
  }

  // 言語を切り替えたら、自動で付けた系列名（Series 1 / 系列 1）も合わせる。取り消し履歴の中も同様に
  const [prevLang, setPrevLang] = useState(lang)
  if (lang !== prevLang) {
    setPrevLang(lang)
    const bases = Object.values(MESSAGES).map((m) => m.seriesBase)
    const relabel = (list: Series[]) => relabelDefaultNames(list, bases, t.seriesBase)
    setSeriesHistory((h) => ({ present: relabel(h.present), past: h.past.map(relabel) }))
  }

  const nextCalib = CALIB_KEYS.find((k) => !calibPx[k])

  const { transform, calibError } = useMemo((): { transform: Transform | null; calibError: CalibrationError['code'] | null } => {
    if (CALIB_KEYS.some((k) => !calibPx[k] || calibVal[k].trim() === '' || Number.isNaN(Number(calibVal[k])))) {
      return { transform: null, calibError: null }
    }
    try {
      const pt = (k: CalibKey) => ({ pixel: calibPx[k]!, value: Number(calibVal[k]) })
      return {
        transform: buildTransform({ x1: pt('x1'), x2: pt('x2'), y1: pt('y1'), y2: pt('y2'), logX, logY }),
        calibError: null,
      }
    } catch (e) {
      if (e instanceof CalibrationError) return { transform: null, calibError: e.code }
      throw e
    }
  }, [calibPx, calibVal, logX, logY])

  // 誤差棒を読んだ点は、その範囲も値に変換する
  const data = useMemo(() => (transform ? points.map((p) => toErrorDataPoint(p, transform)) : []), [transform, points])
  const showErrors = data.some((d) => d.yLow !== undefined || d.xLow !== undefined)

  const autoActive = mode === 'collect' && method === 'auto'
  const shapeActive = mode === 'collect' && method === 'shape'
  /** 自動抽出（色・形）のどちらか。対象範囲・除外範囲の表示と編集に使う */
  const extractActive = autoActive || shapeActive

  // プロット領域: 検出した軸の枠（端の目盛りより外のデータも含める）と、校正 4 点の外接矩形を合わせた範囲
  const axesRegion = useMemo((): Rect | null => {
    const pts = CALIB_KEYS.map((k) => calibPx[k]).filter((p): p is Pixel => !!p)
    if (pts.length < 4) return null
    const xs = pts.map((p) => p.x)
    const ys = pts.map((p) => p.y)
    const m = 2
    const r = { x0: Math.min(...xs) - m, y0: Math.min(...ys) - m, x1: Math.max(...xs) + m, y1: Math.max(...ys) + m }
    if (!axes) return r
    // 軸の線そのものは含めない（線の色が対象の色に近いと拾ってしまうため）
    return {
      x0: Math.min(r.x0, axes.y.at + m),
      y0: Math.min(r.y0, axes.y.from),
      x1: Math.max(r.x1, axes.x.to),
      y1: Math.max(r.y1, axes.x.at - m),
    }
  }, [calibPx, axes])
  const region = auto.restrictToAxes ? axesRegion : null

  const mask = useMemo(() => {
    if (!autoActive || !image || !auto.color) return null
    return colorMask(image.pixels, auto.color, auto.tolerance, region ?? undefined, excludes)
  }, [autoActive, image, auto.color, auto.tolerance, region, excludes])

  const bg = useMemo(() => (image ? backgroundColor(image.pixels) : null), [image])
  const overlay = useMemo(
    () => (mask && image && bg ? maskPreviewDataUrl(mask, image.pixels, bg) : null),
    [mask, image, bg],
  )

  /**
   * 色を決めたら
   *  1. 画像中の他の色と混ざらない許容差を自動で設定し
   *  2. 一致ピクセルの形から「線」か「散布図」かを判定して切り替える
   */
  const chooseColor = (color: RGB) => {
    if (!image) return
    const tolerance = suggestTolerance(image.pixels, color, region ?? undefined, excludes)
    const m = colorMask(image.pixels, color, tolerance, region ?? undefined, excludes)
    const kind = classifyMask(m)
    const barOrientation = kind === 'bars' ? (looksLikeBars(m) ?? 'vertical') : undefined
    setAuto((a) => ({
      ...a,
      color,
      tolerance,
      ...(kind ? { kind, kindAuto: true } : {}),
      ...(barOrientation ? { barOrientation } : {}),
    }))
  }

  // --- 形（お手本）で探す ---
  const ink = useMemo(() => (shapeActive && image && bg ? inkMap(image.pixels, bg) : null), [shapeActive, image, bg])
  const scoreMap = useMemo(
    () => (ink && shape ? matchTemplate(ink, shape.template, region ?? undefined, excludes) : null),
    [ink, shape, region, excludes],
  )
  const shapeMatches = useMemo(
    () => (scoreMap && shape ? findPeaks(scoreMap, shape.template, shapeThreshold) : null),
    [scoreMap, shape, shapeThreshold],
  )

  const chooseTemplate = (p: Pixel) => {
    if (!ink) return
    setShape(buildTemplate(ink, p, region ?? undefined, excludes))
  }

  const traceAt = (p: Pixel) => {
    if (!ink) return
    const path = traceFromSeed(ink, p, { region: region ?? undefined, exclude: excludes })
    if (path.length < 2) {
      flash(t.lineNotFound)
      return
    }
    setTraces((ts) => [...ts, path])
  }

  // たどった区間を等間隔に間引き、x の順に並べる（グラフの線は x の関数なので）
  const tracedPoints = useMemo(
    () => traces.flatMap((t) => resamplePath(t, traceSpacing)).sort((a, b) => a.x - b.x),
    [traces, traceSpacing],
  )

  /**
   * 誤差棒を読む（errorBars が off でなければ）。isInk は誤差棒の色のインクがあるか、
   * radius はマーカーの半径（省略時は、中心を通るインクの短い方の向きの長さから推定する）
   */
  const withErrorBars = (pts: Pixel[], isInk: (x: number, y: number) => boolean, radius?: number): ErrorPixel[] => {
    if (errorBars === 'off') return pts
    const run = (p: Pixel, dx: number, dy: number) => {
      let n = 0
      while (n < 200 && isInk(Math.round(p.x) + dx * (n + 1), Math.round(p.y) + dy * (n + 1))) n++
      return n
    }
    return pts.map((p) => {
      const r = radius ?? Math.min(run(p, 1, 0) + run(p, -1, 0), run(p, 0, 1) + run(p, 0, -1)) / 2 + 1
      return measureErrorBars(isInk, p, { radius: r, directions: errorBars })
    })
  }

  const runShapeExtract = () => {
    const found = (shapeMatches ?? []).map(({ x, y }) => ({ x, y }))
    const pts =
      shapeKind === 'markers'
        ? ink && shape
          ? withErrorBars(
              found,
              (x, y) => x >= 0 && y >= 0 && x < ink.width && y < ink.height && ink.data[y * ink.width + x] >= 0.35,
              shape.template.radius,
            )
          : found
        : tracedPoints
    if (!pts.length) return
    updatePoints(() => pts)
    flash(t.extracted(active.name, pts.length))
  }

  /** 系列を切り替える。たどり途中の線は別の系列に混ざらないよう捨てる */
  const selectSeries = (id: string) => {
    if (id === active.id) return
    setActiveId(id)
    setTraces([])
    setHovered(null)
  }
  const addSeries = () => {
    const s = { ...createSeries(seriesList, t.seriesBase), panelId: panel.id }
    updateSeriesList((list) => [...list, s])
    selectSeries(s.id)
  }
  const deleteSeries = (id: string) => {
    // パネルの最後の系列は消さずに空にする
    if (panelSeries.length <= 1) {
      updatePoints(() => [])
      return
    }
    const next = removeSeries(seriesList, id)
    updateSeriesList(() => next)
    if (id === active.id) selectSeries(panelSeries.find((s) => s.id !== id)!.id)
  }

  // --- パネル ---
  const selectPanel = (id: string) => {
    if (id === panel.id) return
    const target = panels.find((p) => p.id === id)
    if (!target) return
    setActivePanelId(id)
    const first = seriesList.find((s) => panelOf(s, panels) === id)
    if (first) setActiveId(first.id)
    setTraces([])
    setHovered(null)
    setShape(null)
    setPicking(false)
    setDrawingPanel(false)
    if (!panelTransform(target)) setMode('calibrate')
  }
  const addPanel = () => {
    const p = createPanel(panels)
    setPanels((ps) => [...ps, p])
    setActivePanelId(p.id)
    setTraces([])
    setHovered(null)
    setShape(null)
    setPicking(false)
    setMode('calibrate')
    // 新しいパネルは、まずグラフの範囲をドラッグして軸を検出してもらう
    setDrawingPanel(true)
  }
  const removePanel = (id: string) => {
    if (panels.length <= 1) return
    const rest = panels.filter((p) => p.id !== id)
    setPanels(rest)
    updateSeriesList((list) => list.filter((s) => panelOf(s, panels) !== id))
    setAxesByPanel((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)))
    if (id === panel.id) {
      setActivePanelId(rest[0].id)
      if (!panelTransform(rest[0])) setMode('calibrate')
    }
  }
  /** ドラッグした範囲の中で軸を検出し、選択中のパネルの校正点を置く */
  const detectPanelAxes = (r: Rect) => {
    setDrawingPanel(false)
    if (!image || !bg) return
    const found = detectAxes(inkMap(image.pixels, bg), r)
    setAxesByPanel((m) => ({ ...m, [panel.id]: found }))
    if (found) setCalibPx({ ...found.points })
    else flash(t.panelAxesNotFound)
  }

  const regionControls = (
    <RegionControls
      restrictToAxes={auto.restrictToAxes}
      onRestrictChange={(v) => setAuto((a) => ({ ...a, restrictToAxes: v }))}
      excludeCount={excludes.length}
      drawingExclude={drawingExclude}
      onToggleDrawExclude={() => {
        setDrawingExclude((d) => !d)
        setPicking(false)
      }}
      onClearExcludes={() => setExcludes([])}
    />
  )

  // 散布図モードでは検出結果を事前に計算し、件数をプレビューする
  const detectedMarkers = useMemo(() => {
    if (!mask) return null
    if (auto.kind === 'points') return detectMarkers(mask, { minArea: auto.minArea })
    // 棒グラフ: 棒の値の位置（縦棒なら上端の中央）を点にする
    if (auto.kind === 'bars') return detectBars(mask, { orientation: auto.barOrientation }).map((b) => b.value)
    return null
  }, [mask, auto.kind, auto.minArea, auto.barOrientation])

  const runExtract = () => {
    if (!mask) return
    const found = auto.kind === 'line' ? traceLine(mask, auto.step) : (detectedMarkers ?? [])
    const pts =
      auto.kind === 'points'
        ? withErrorBars(found, (x, y) => x >= 0 && y >= 0 && x < mask.width && y < mask.height && mask.data[y * mask.width + x] === 1)
        : found
    updatePoints(() => pts)
    flash(t.extracted(active.name, pts.length))
  }

  // データ取得モード中は Backspace で直前の点を取り消す
  const activeSeriesId = active.id
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (mode !== 'collect' || (e.target as HTMLElement).tagName === 'INPUT') return
      if (e.key === 'z' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setSeriesHistory(undo)
      } else if (e.key === 'Backspace') {
        // 選択中の系列で、ホバー中の点があればそれを、なければ最後の点を消す
        e.preventDefault()
        setSeriesHistory((h) =>
          commit(
            h,
            updateSeriesPoints(h.present, activeSeriesId, (ps) =>
              hoveredIndex !== null ? ps.filter((_, j) => j !== hoveredIndex) : ps.slice(0, -1),
            ),
          ),
        )
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, hoveredIndex, activeSeriesId])

  const handleCanvasClick = (p: Pixel) => {
    if (mode === 'calibrate') {
      // 検出した目盛りの近くなら PlotCanvas がその位置に吸い付けてから渡してくる（snapTargets）
      if (nextCalib) setCalibPx((c) => ({ ...c, [nextCalib]: p }))
    } else if (picking && image) {
      if (method === 'shape' && shapeKind === 'line') {
        // 線は続けて何本（何区間）でもクリックできるよう、待ち状態のままにする
        traceAt(p)
        return
      }
      if (method === 'shape') chooseTemplate(p)
      else chooseColor(sampleColor(image.pixels, p))
      setPicking(false)
    } else {
      updatePoints((ps) => [...ps, p])
    }
  }

  // 軸の設定中は、検出した目盛り（校正点を置ける候補）を薄く表示する
  const tickMarkers: Marker[] =
    mode === 'calibrate' && axes
      ? [
          ...axes.x.ticks.map((x) => ({ pixel: { x, y: axes.x.at }, kind: 'tick' as const })),
          ...axes.y.ticks.map((y) => ({ pixel: { x: axes.y.at, y }, kind: 'tick' as const })),
        ]
      : []

  const markers: Marker[] = [
    ...tickMarkers,
    ...CALIB_KEYS.flatMap((k) => (calibPx[k] ? [{ pixel: calibPx[k]!, label: CALIB_LABEL[k], kind: 'calib' as const }] : [])),
    // 選択中以外の系列（ほかのパネルの系列も）は薄く、操作できない状態で下に描く
    ...seriesList
      .filter((s) => s.id !== active.id)
      .flatMap((s) =>
        s.points.map((pixel) => ({
          pixel,
          kind: 'data' as const,
          color: SERIES_COLORS[s.color],
          dim: true,
          interactive: false,
        })),
      ),
    ...points.map((pixel, i) => ({
      pixel,
      kind: 'data' as const,
      color: SERIES_COLORS[active.color],
      highlight: i === hoveredIndex,
      err: hasErrorBars(pixel) ? pixel : undefined,
    })),
  ]

  /** 全系列を（それぞれのパネルの軸で）データ座標に変換して、選んだ形式で書き出す */
  const exportAll = () => {
    const byId = new Map(panels.map((p) => [p.id, { name: p.name, transform: panelTransform(p) }]))
    return exportSeries(
      seriesList.map((s) => {
        const p = byId.get(panelOf(s, panels))!
        return {
          name: s.name,
          points: p.transform ? s.points.map((pt) => toErrorDataPoint(pt, p.transform!)) : [],
          ...(panels.length > 1 ? { panel: p.name } : {}),
        }
      }),
      exportFormat,
      { interpolate },
    )
  }
  const totalPoints = seriesList.reduce((n, s) => n + s.points.length, 0)

  const exportBase = image?.name.replace(/\.[^.]+$/, '') || 'plot'

  return (
    <div className="app">
      <header className="topbar">
        <h1>PlotPick</h1>
        <div className="topbar-actions">
          <div className="segmented small lang-switch" role="tablist" aria-label={t.language}>
            {LANGS.map((l) => (
              <button
                key={l.id}
                role="tab"
                lang={l.id}
                aria-selected={lang === l.id}
                className={lang === l.id ? 'active' : ''}
                onClick={() => setLang(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
          <label className="btn" title={t.openTitle}>
            {t.openImage}
            <input
              type="file"
              accept={`image/*,application/pdf,.pdf,${PROJECT_EXTENSION}`}
              hidden
              onChange={(e) => {
                if (e.target.files?.[0]) loadFile(e.target.files[0])
                e.target.value = '' // 同じファイルをもう一度選んでも読み込めるように
              }}
            />
          </label>
          <button className="btn" disabled={!image} onClick={saveProject} title={t.saveProjectTitle}>
            {t.saveProject}
          </button>
        </div>
      </header>

      <main className="workspace">
        {image ? (
          <ZoomStage key={image.url} width={image.width} height={image.height}>
              <PlotCanvas
                src={image.url}
                width={image.width}
                height={image.height}
                markers={markers}
                onClick={handleCanvasClick}
                overlay={overlay}
                region={extractActive ? region : null}
                excludeRects={extractActive ? excludes : []}
                picking={picking}
                drawing={(extractActive && drawingExclude) || (mode === 'calibrate' && drawingPanel)}
                preview={
                  shapeActive && shapeKind === 'markers' && shapeMatches && shape
                    ? { points: shapeMatches, radius: shape.template.radius }
                    : shapeActive && shapeKind === 'line'
                      ? { points: tracedPoints, radius: 1 }
                      : null
                }
                previewPaths={shapeActive && shapeKind === 'line' ? traces : []}
                snapTargets={mode === 'calibrate' && axes && nextCalib ? tickCandidates(axes, nextCalib) : []}
                onRect={(r) => {
                  if (mode === 'calibrate' && drawingPanel) {
                    detectPanelAxes(r)
                    return
                  }
                  setExcludes((xs) => [...xs, r])
                  setDrawingExclude(false)
                }}
                onHoverPoint={
                  mode === 'collect' ? (i) => setHovered(i === null ? null : { index: i, from: 'canvas' }) : undefined
                }
                onPointClick={mode === 'collect' ? removePoint : undefined}
                onPointMove={
                  mode === 'collect' ? (i, to) => updatePoints((ps) => ps.map((p, j) => (j === i ? to : p))) : undefined
                }
              />
          </ZoomStage>
        ) : (
          <section className="stage">
            <div className="empty">
              <p className="empty-title">{t.emptyTitle}</p>
              <p className="empty-sub">{t.emptySub}</p>
            </div>
          </section>
        )}

        <aside className="sidebar">
          <div className="steps">
            <button className={mode === 'calibrate' ? 'step active' : 'step'} onClick={() => setMode('calibrate')}>
              {t.stepCalibrate}
            </button>
            <button
              className={mode === 'collect' ? 'step active' : 'step'}
              disabled={!transform}
              onClick={() => setMode('collect')}
            >
              {t.stepCollect}
            </button>
          </div>

          {mode === 'calibrate' && (
            <div className="panel">
              {image && (
                <PanelBar
                  panels={panels}
                  activeId={panel.id}
                  calibrated={(p) => !!panelTransform(p)}
                  onSelect={selectPanel}
                  onAdd={addPanel}
                  onRename={(id, name) => setPanels((ps) => ps.map((p) => (p.id === id ? { ...p, name } : p)))}
                  onRemove={removePanel}
                  onDetectArea={() => setDrawingPanel((d) => !d)}
                  detecting={drawingPanel}
                />
              )}
              <p className="hint">
                {!image
                  ? t.loadImageFirst
                  : drawingPanel
                    ? t.dragPanelAreaHint
                    : nextCalib
                    ? t.clickCalib(CALIB_LABEL[nextCalib], t.calibHint[nextCalib])
                    : axes
                      ? t.axesDetected
                      : t.enterValues}
              </p>
              {image && (axes ? (
                <p className="hint small">
                  {t.snapNote}{' '}
                  <button className="link" onClick={() => setCalibPx({ ...axes.points })}>
                    {t.redetect}
                  </button>
                </p>
              ) : (
                <p className="hint small">{panels.length > 1 ? t.panelAreaHint : t.axesNotDetected}</p>
              ))}
              {CALIB_KEYS.map((k) => (
                <div key={k} className={`calib-row ${nextCalib === k ? 'current' : ''}`}>
                  <span className="calib-label">{CALIB_LABEL[k]}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder={t.valuePlaceholder}
                    value={calibVal[k]}
                    onChange={(e) => setCalibVal((v) => ({ ...v, [k]: e.target.value }))}
                  />
                  <span className={calibPx[k] ? 'calib-status done' : 'calib-status'}>{calibPx[k] ? '✓' : '—'}</span>
                  {calibPx[k] && (
                    <button
                      className="link"
                      onClick={() =>
                        setCalibPx((c) => {
                          const { [k]: _, ...rest } = c
                          return rest
                        })
                      }
                    >
                      {t.replacePoint}
                    </button>
                  )}
                </div>
              ))}
              <div className="log-toggles">
                <label><input type="checkbox" checked={logX} onChange={(e) => setLogX(e.target.checked)} /> {t.logX}</label>
                <label><input type="checkbox" checked={logY} onChange={(e) => setLogY(e.target.checked)} /> {t.logY}</label>
              </div>
              {calibError && <p className="error">{t.calibError[calibError]}</p>}
              <button className="btn primary block" disabled={!transform} onClick={() => setMode('collect')}>
                {t.goCollect}
              </button>
            </div>
          )}

          {mode === 'collect' && (
            <div className="panel">
              {panels.length > 1 && (
                <PanelBar panels={panels} activeId={panel.id} calibrated={(p) => !!panelTransform(p)} onSelect={selectPanel} />
              )}
              <SeriesBar
                series={panelSeries}
                activeId={active.id}
                onSelect={selectSeries}
                onAdd={addSeries}
                onRename={(id, name) => updateSeriesList((list) => renameSeries(list, id, name))}
                onRemove={deleteSeries}
              />
              <div className="segmented">
                <button
                  className={method === 'auto' ? 'active' : ''}
                  onClick={() => {
                    setMethod('auto')
                    setPicking(false)
                  }}
                >
                  {t.methodColor}
                </button>
                <button
                  className={method === 'shape' ? 'active' : ''}
                  onClick={() => {
                    setMethod('shape')
                    setPicking(false)
                  }}
                >
                  {t.methodShape}
                </button>
                <button
                  className={method === 'manual' ? 'active' : ''}
                  onClick={() => {
                    setMethod('manual')
                    setPicking(false)
                  }}
                >
                  {t.methodManual}
                </button>
              </div>
              {method === 'auto' ? (
                <AutoExtractPanel
                  settings={auto}
                  onChange={setAuto}
                  picking={picking}
                  onTogglePicking={() => {
                    setPicking((p) => !p)
                    setDrawingExclude(false)
                  }}
                  onColorInput={chooseColor}
                  onAutoTolerance={() => auto.color && chooseColor(auto.color)}
                  regionControls={regionControls}
                  errorBarControls={<ErrorBarSelect value={errorBars} onChange={setErrorBars} />}
                  matchCount={mask?.count ?? null}
                  markerCount={detectedMarkers?.length ?? null}
                  onExtract={runExtract}
                />
              ) : method === 'shape' ? (
                <ShapeExtractPanel
                  kind={shapeKind}
                  onKindChange={(k) => {
                    setShapeKind(k)
                    setPicking(false)
                  }}
                  traced={{ segments: traces.length, points: tracedPoints.length }}
                  spacing={traceSpacing}
                  onSpacingChange={setTraceSpacing}
                  onClearTraces={() => setTraces([])}
                  picking={picking}
                  onTogglePicking={() => {
                    setPicking((p) => !p)
                    setDrawingExclude(false)
                  }}
                  sample={
                    shape && image
                      ? { src: image.url, imageWidth: image.width, center: shape.center, radius: shape.template.radius }
                      : null
                  }
                  threshold={shapeThreshold}
                  onThresholdChange={setShapeThreshold}
                  matchCount={shapeMatches?.length ?? null}
                  regionControls={regionControls}
                  errorBarControls={<ErrorBarSelect value={errorBars} onChange={setErrorBars} />}
                  onExtract={runShapeExtract}
                />
              ) : (
                <p className="hint">{t.manualHint}</p>
              )}
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>#</th><th>x</th><th>y</th>{showErrors && <th title={t.errorRangeTitle}>{t.errorRange}</th>}<th /></tr>
                  </thead>
                  <tbody>
                    {data.map((d, i) => (
                      <tr
                        key={i}
                        ref={(el) => {
                          rowRefs.current[i] = el
                        }}
                        className={i === hoveredIndex ? 'hovered' : undefined}
                        onMouseEnter={() => setHovered({ index: i, from: 'table' })}
                        onMouseLeave={() => setHovered(null)}
                      >
                        <td>{i + 1}</td>
                        <td>{d.x.toPrecision(5)}</td>
                        <td>{d.y.toPrecision(5)}</td>
                        {showErrors && (
                          <td className="err-range">
                            {d.yLow !== undefined && `${d.yLow.toPrecision(4)}–${d.yHigh!.toPrecision(4)}`}
                            {d.xLow !== undefined && ` (x ${d.xLow.toPrecision(4)}–${d.xHigh!.toPrecision(4)})`}
                          </td>
                        )}
                        <td>
                          <button className="link" onClick={() => removePoint(i)}>×</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.length === 0 && <p className="muted">{t.noPoints}</p>}
              </div>
              <div className="export-row">
                <select
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                  aria-label={t.exportFormat}
                  title={t.exportFormat}
                >
                  {EXPORT_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {t.formats[f]}
                    </option>
                  ))}
                </select>
                {exportFormat === 'wide-csv' && (
                  <label className="check" title={t.interpolateTitle}>
                    <input type="checkbox" checked={interpolate} onChange={(e) => setInterpolate(e.target.checked)} />
                    {t.interpolate}
                  </label>
                )}
              </div>
              <div className="actions">
                <button
                  className="btn"
                  disabled={!totalPoints}
                  title={t.copyTitle}
                  onClick={async () => {
                    await platform.copyText(exportAll().text)
                    flash(t.copied)
                  }}
                >
                  {t.copy}
                </button>
                <button
                  className="btn primary"
                  disabled={!totalPoints}
                  title={t.saveTitle}
                  onClick={() => {
                    const { text, extension, mime } = exportAll()
                    void platform.saveTextFile(exportBase + extension, text, mime)
                  }}
                >
                  {t.save}
                </button>
                <button className="btn ghost" disabled={!data.length} onClick={() => updatePoints(() => [])}>
                  {t.clearAll}
                </button>
                <button
                  className="btn ghost"
                  disabled={!seriesHistory.past.length}
                  onClick={undoPoints}
                  title="⌘Z / Ctrl+Z"
                >
                  {t.undo}
                </button>
              </div>
            </div>
          )}
        </aside>
      </main>

      {pdfFile && (
        <PdfPicker
          key={`${pdfFile.name}-${pdfFile.lastModified}-${pdfFile.size}`}
          file={pdfFile}
          onClose={() => setPdfFile(null)}
          onPick={(blob, name) => {
            setPdfFile(null)
            loadFile(new File([blob], name, { type: 'image/png' }))
          }}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
