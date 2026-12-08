# @plotpick/mcp

PlotPick の MCP サーバー（stdio）。Claude などの AI から、手元のグラフ画像（PNG / JPEG）の数値データを取り出せる。
画像はローカルで処理し、外部には送らない。

AI は画像を見て「目盛りの数値」「どの色・どの線が何の系列か」を判断し、
ピクセル単位の検出・抽出（軸・目盛りの位置、色や形での抽出、線のたどり）をこのサーバーが受け持つ。

## ツール

| ツール | 内容 |
|---|---|
| `detect_axes` | 軸と主目盛りを検出。目盛りに番号（x0, x1, … / y0, y1, …）を振った画像と、校正点の候補を返す |
| `inspect_colors` | 背景以外の主な色（16 進・割合・画素の例） |
| `extract_by_color` | 色で 1 系列を抽出（線 / 散布図を自動判定、許容差も自動） |
| `find_markers` | お手本のマーカーと同じ形のものを探す（1 色の図向け） |
| `trace_line` | 線の上の点から線をたどる（1 色の図向け。マーカー・交差を通り抜け、実線/破線を区別） |
| `preview` | 座標グリッドと抽出結果を重ねた確認用画像 |
| `export_csv` | 系列をまとめて CSV に（.csv への保存も可。上書きは明示したときだけ） |

## 使い方（ビルドしてローカルで動かす）

```sh
npm install
npm run build -w @plotpick/core -w @plotpick/mcp
```

Claude Code に登録する:

```sh
claude mcp add plotpick -- node /absolute/path/to/plot-digitizer/packages/mcp/dist/cli.js
```

Claude Desktop などは設定ファイルに:

```json
{
  "mcpServers": {
    "plotpick": { "command": "node", "args": ["/absolute/path/to/plot-digitizer/packages/mcp/dist/cli.js"] }
  }
}
```

例: 「~/papers/fig2.png の各系列のデータを CSV にして ~/papers/fig2.csv に保存して」
