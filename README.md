# Amadeus Bio

胸ベルト（Polar H10）の心拍と、Oura の朝の値を同じ日付で並べる記録アプリ。Amadeus の姉妹版。

公開URL：https://takumi-phi.github.io/amadeus-bio/

要件の正本：Notion「Amadeus 生体データ統合企画書｜Oura × Polar H10」

## 画面

| 画面 | 内容 |
| --- | --- |
| DAY | 測定日の心拍（推移・平均・最高・測定点・5秒超の間隔）と、当日朝・翌朝の値の差 |
| INPUT | Polar Flow の TCX を1セッションずつ追加、Oura の睡眠時間・平均HRV・最低心拍を手入力 |
| FILE | JSON で保存・復元。自動保存はない |
| TRIAL | 実機試験 T01〜T04 の判定、Flow との差の計算、試験記録のコピー |

## 決めごと

- 測定日は最初の有効な心拍点の日本時間の日付。日付をまたいでも分けない。Oura は起床日
- 差は「翌朝 − 当日朝」。片方が欠けたら計算しない
- 平均は測定点の単純平均。5秒を超える間隔で線を切る
- 同じ時刻を含む記録、時間帯が重なる記録は追加しない
- 時間帯のない時刻、0や250を超える心拍は除き、件数を表示する

## 保存形式（schema 1）

`{app, schema, version, savedAt, sessions:[{cat, start, dt, hr, skipped}], mornings:{日付:{sleep, hrv, rhr}}, trial}`

`cat` は `work`・`train`・`other`。`start` は UTC のミリ秒、`dt` は直前の点からのミリ秒（先頭は0）、`sleep` は分、欠測は `null`。

## 構成と試験

`index.html` 1枚と、ホーム画面用の `manifest.webmanifest`・`icons/`。ビルド・外部ライブラリ・外部通信なし。試験は `node tests/smoke.js`（Playwright・Chromium、架空データのみ）。公開版に対しては `URL=https://takumi-phi.github.io/amadeus-bio/ node tests/smoke.js`。

iPhone・iPad の実機と、Polar Flow の実ファイルは未検証（v0.1.0 時点）。
