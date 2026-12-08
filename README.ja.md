# README Switcher for GitHub

[English](./README.md) | **日本語**

GitHub のリポジトリトップおよびディレクトリ（`/tree/...`）画面に以下の機能を追加する軽量ブラウザ拡張機能です。

<img width="557" height="200" alt="image" src="https://github.com/user-attachments/assets/7052f876-a7e3-4735-ad7b-5f2a42d9803c" />

## 主な機能

1. **他言語README のコントロールタブ追加**
   - DOM 上のファイル一覧および README 内の翻訳リンクから `README.ja.md` / `README_zh-CN.md` / `docs/ja/README.md` 等を自動検出
   - ハイブリッド表示により、優先言語は `README (JA)` のように1クリック直タブとして並べ、多言語リポジトリで溢れる言語は `🌐` ドロップダウンメニューに集約
   - 優先言語の README が存在する場合は初回表示時に自動で切り替え（Popup から ON/OFF 変更可）
2. **README 内 `.md` リンクのインライン切替**
   - 同一リポジトリ内の `.md` / `.markdown` リンクをクリックした際、ページ遷移せず現在のビューワー内で表示を切り替えます
   - GitHub 公式レンダリング済み HTMLを抽出・サニタイズし、GFM Alerts・Mermaid・数式・シンタックスハイライトを本家と同一に描画
   - サブディレクトリ内の `.md` でも相対リンクや相対画像パスを自動解決し、セッション内 LRU メモリキャッシュで再表示
3. **バニラ風の履歴・ヘッダー統合 & SPA 追従**
   - `?md=path/to/file.md` クエリと `history.pushState` / `popstate` 連動により、ブラウザの「戻る／進む」、ページリロード復元、`#heading` アンカーリンクに対応
   - デフォルト以外の `.md` 表示中のみ既存ヘッダー右側に相対パス表示と「標準 blob ページを開く（`↗`）」ボタンを統合し、`Edit` リンク先も追従

## インストール手順

### GitHub Releases から導入する

[Releases](https://github.com/kyonshi0104/github-readme-switcher/releases) ページから、お使いのブラウザ向けの最新 ZIP をダウンロードしてください。

- **Chrome / Edge**:
  1. `github-readme-switcher-vX.Y.Z-chrome.zip` をダウンロードして展開する。
  2. `chrome://extensions`（Edge は `edge://extensions`）を開き、「デベロッパー モード」を有効化する。
  3. 「パッケージ化されていない拡張機能を読み込む」から展開したフォルダを選択する。
- **Firefox**:
  1. `github-readme-switcher-vX.Y.Z-firefox.zip` をダウンロードする。
  2. `about:debugging#/runtime/this-firefox` を開く。
  3. 「一時的なアドオンを読み込む...」からダウンロードした ZIP ファイル（または展開後の `manifest.json`）を選択する。
  > 注意: 未署名パッケージのため、通常版の Firefox では一時的なアドオンとして読み込まれます（ブラウザ終了時に解除されます）。

### ローカルビルドから読み込む

`pnpm run build` 実行後以下から読み込んでください。

- **Chrome / Edge**: `chrome://extensions`（Edge は `edge://extensions`）で「デベロッパー モード」を有効化し、「パッケージ化されていない拡張機能を読み込む」から `dist/chrome` フォルダを選択する。
- **Firefox**: `about:debugging#/runtime/this-firefox` を開き、「一時的なアドオンを読み込む...」から `dist/firefox/manifest.json` を選択する。

## Setup, Build & Test

```bash
# 依存パッケージのインストール
pnpm install

# 型チェック & 単体テスト (Vitest + jsdom)
pnpm run typecheck
pnpm test

# Chrome / Edge & Firefox 両ターゲットのビルド
pnpm run build

# 個別ビルド / ウォッチビルド
pnpm run build:chrome    # -> dist/chrome
pnpm run build:firefox   # -> dist/firefox
pnpm run watch:chrome
```