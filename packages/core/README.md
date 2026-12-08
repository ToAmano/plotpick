# @plotpick/core

グラフ画像から数値データを取り出す処理（PlotPick の中身）。UI に依存せず、ブラウザでも Node でも動く。

```js
import { backgroundColor, buildTransform, colorMask, detectAxes, inkMap, toCsv, traceLine } from '@plotpick/core'
import { loadImage } from '@plotpick/core/node'

const img = await loadImage('figure.png') // PNG / JPEG
const axes = detectAxes(inkMap(img, backgroundColor(img))) // 軸と目盛り。points が校正点の候補
const { x1, x2, y1, y2 } = axes.points
const transform = buildTransform({
  x1: { pixel: x1, value: 0 },
  x2: { pixel: x2, value: 1 },
  y1: { pixel: y1, value: 0 },
  y2: { pixel: y2, value: 1000 },
  logX: false,
  logY: false,
})
const line = traceLine(colorMask(img, { r: 220, g: 30, b: 30 }, 40), 8) // 赤い線を 8px おきに
console.log(toCsv(line.map(transform)))
```

主な関数:

- 軸: `detectAxes`
- 座標変換: `buildTransform`
- 色で抽出: `colorMask`, `suggestTolerance`, `classifyMask`, `traceLine`, `detectMarkers`
- 形で抽出: `inkMap`, `buildTemplate`, `matchTemplate`, `findPeaks`
- 線のたどり: `traceFromSeed`, `resamplePath`
- 書き出し: `toCsv`, `seriesToCsv`
- プロジェクトファイル: `serializeProject`, `parseProject`

ビルド: `npm run build -w @plotpick/core`（`dist/` に出力）
