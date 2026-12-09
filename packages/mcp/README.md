# @plotpick/mcp

PlotPick の MCP サーバー。Claude などの AI から、グラフ画像（PNG / JPEG）の数値データを取り出せる。

- **リモート版**（`https://plotpick-app.vercel.app/api/mcp`）: URL を登録するだけで使える。画像は URL か data URL で渡す
- **ローカル版**（stdio）: 手元のファイルをそのまま読める。画像は外部に送らない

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
| `export_csv` | 系列をまとめて CSV / TSV / JSON に（ローカル版はファイルへの保存も可。上書きは明示したときだけ） |

## リモート版を使う

Claude Code:

```sh
claude mcp add --transport http plotpick https://plotpick-app.vercel.app/api/mcp
```

Claude（claude.ai / デスクトップ）は「設定 → コネクタ → カスタムコネクタを追加」で同じ URL を登録する。

- 画像は **公開されている `https://` の URL** で渡すのがおすすめ。data URL（`data:image/png;base64,...`）も使えるが、
  画像の中身を AI が書き出すことになり、トークンを多く使う
- 上限: 画像 10MB・900 万画素まで、data URL を含むリクエスト全体で 4.4MB まで
- 手元のファイルのパスは使えない。`export_csv` はファイルに保存せず、文字列を返すだけ
- 認証は無い（誰でも呼べる）。呼び出しは同じ IP から 1 分あたり 60 回まで（超えると HTTP 429。Vercel のファイアウォールの規則「MCP rate limit」で設定。コードには無い）
- サーバーの内側のアドレス（localhost・プライベート IP）の URL は取りに行かない
- 状態を持たない（ツールは毎回画像を受け取る）。同じ画像は、同じサーバーのインスタンスにいるあいだだけ読み直さずに使う

例: 「https://example.com/fig2.png の各系列のデータを CSV にして」

## ローカル版を使う（ビルドして動かす）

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

ローカル版でも、画像に URL や data URL を渡せる。

## 構成

- `src/server.ts`: ツールの定義（`createServer({ remote })`）
- `src/tools.ts`: ツールの中身
- `src/images.ts`: 画像の読み込み（パス・URL・data URL、上限、内側のアドレスの拒否）
- `src/cli.ts`: stdio で起動（`plotpick-mcp`）
- `src/http.ts`: Streamable HTTP（Web 標準の Request → Response）。ルートの `api/mcp.ts` が Vercel Functions として公開する
