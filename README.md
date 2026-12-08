# PlotPick

グラフ画像から数値データを取り出すツール（https://plotpick-app.vercel.app）。色・形（お手本のマーカー）・線のたどりで自動抽出でき、系列ごとに CSV で書き出せる。
処理はすべてブラウザ内で完結する（画像はサーバーに送られない）。

## 開発

```sh
npm install
npm run dev     # http://localhost:5173
npm test        # コアロジックのテスト
npm run build   # dist/ に静的ファイルを出力
```

## 構成

```
src/
  core/        純粋なロジック（UI・プラットフォーム非依存。*.test.ts がテスト）
    axes.ts          軸の自動検出（軸の線・目盛りを探し、校正点の候補を置く）
    calibration.ts   4 点キャリブレーション → ピクセル⇔データ座標変換（線形/対数、回転対応）
    extract.ts       色による抽出（許容差の自動設定、線/散布図の自動判定、重なったマーカーの分割）
    template.ts      形による抽出（お手本のマーカーと同じ形を探す。1 色の図向け）
    trace.ts         線のたどり（交差点・マーカーを通り抜け、平行な実線/破線を区別）
    series.ts        系列の管理
    history.ts       取り消し（Undo）
    export.ts        CSV 出力（複数系列は series,x,y 形式）
    project.ts       プロジェクトファイル（.plotpick: 画像・軸・系列を 1 つの JSON に保存し、再開する）
  i18n/        表示言語（英語・日本語）。messages.tsx に文言。既定は英語、選択はブラウザに保存
  platform/    Web / Mac アプリで実装が変わる処理（ファイル保存・クリップボード）
  components/  UI 部品（PlotCanvas: 画像表示・拡大鏡・点の強調、各抽出パネル、系列の帯）
  hooks/       useImageInput: 貼り付け / ドロップ / ファイル選択
```

## デプロイ

本番: https://plotpick-app.vercel.app

Vercel（Vite を自動検出。ビルド設定不要）。GitHub の main ブランチへの push で本番に自動デプロイされる。
main 以外のブランチへの push ではプレビュー用の URL が作られる（本番には影響しない）。

## Mac アプリ化（予定）

Tauri 2 を使う。方針:

- サーバー依存の機能は使わない（静的ファイルのみ）
- ファイル I/O などは `src/platform/` 経由にし、`tauri.ts` を追加して差し替える
- Mac 版は WebKit で動くため、Safari でも動作確認する
