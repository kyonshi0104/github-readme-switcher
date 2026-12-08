# README Switcher for GitHub

**English** | [日本語](./README.ja.md)

A lightweight browser extension that adds the following features to GitHub repository home and directory (`/tree/...`) pages.

<img width="557" height="200" alt="image" src="https://github.com/user-attachments/assets/5faee132-79e2-49bd-9109-719beded7c52" />


## Features

1. **Localized README Control Tabs (Primer-compliant)**
   - Automatically detects files such as `README.ja.md`, `README_zh-CN.md`, and `docs/ja/README.md` from the DOM file list and translation links inside the README.
   - Hybrid layout displays preferred languages as direct one-click tabs (e.g., `README (JA)`) while grouping overflow languages in multilingual repositories into a `🌐` dropdown menu.
   - Automatically switches to your preferred language README on initial page load if available (can be toggled ON/OFF from the extension popup).
2. **Inline Switching for `.md` Links in README**
   - Clicking `.md` / `.markdown` links within the same repository switches content inside the current viewer without a full page navigation.
   - Extracts and sanitizes GitHub's officially rendered HTML to render GFM Alerts, Mermaid diagrams, math equations, and syntax highlighting identically to native GitHub.
   - Automatically resolves relative links and relative image paths even for `.md` files in subdirectories, caching rendered views in an in-session LRU memory cache.
3. **Native-like History & Header Integration + SPA Support**
   - Syncs `?md=path/to/file.md` query parameters with `history.pushState` / `popstate` to support browser Back/Forward navigation, page reload restoration, and `#heading` anchor links.
   - Only when viewing a non-default `.md` file, integrates the relative path display and an "Open standard blob page (`↗`)" button into the right side of the existing header, and updates the `Edit` link target accordingly.

## Installation

### From GitHub Releases

Download the latest archive for your browser from the [Releases](https://github.com/kyonshi0104/github-readme-switcher/releases) page.
- **Chrome / Edge**:
  1. Download and extract `github-readme-switcher-vX.Y.Z-chrome.zip`.
  2. Open `chrome://extensions` (or `edge://extensions` on Edge) and enable **Developer mode**.
  3. Click **Load unpacked** and select the extracted folder.
- **Firefox**:
  1. Download `github-readme-switcher-vX.Y.Z-firefox.zip`.
  2. Open `about:debugging#/runtime/this-firefox`.
  3. Click **Load Temporary Add-on...** and select the downloaded ZIP file (or `manifest.json` after extracting).
  > Note: Since the release archive is unsigned, standard Firefox loads it as a temporary add-on (removed on browser restart).

### From Local Build

After running `pnpm run build`:

- **Chrome / Edge**: Open `chrome://extensions` (or `edge://extensions`), enable **Developer mode**, click **Load unpacked**, and select `dist/chrome`.
- **Firefox**: Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and select `dist/firefox/manifest.json`.

## Setup, Build & Test

```bash
# Install dependencies
pnpm install

# Type-check & unit tests (Vitest + jsdom)
pnpm run typecheck
pnpm test

# Build for both Chrome / Edge & Firefox
pnpm run build

# Target-specific / watch builds
pnpm run build:chrome    # -> dist/chrome
pnpm run build:firefox   # -> dist/firefox
pnpm run watch:chrome
```