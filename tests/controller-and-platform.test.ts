import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadmeExtensionController } from '../src/core/controller.js';
import { MarkdownFetcher } from '../src/core/fetcher.js';
import { applyI18n, getMessage } from '../src/platform/i18n.js';
import { createManifest } from '../src/platform/manifest.js';
import { type ExtensionSettings, loadSettings, normalizeSettings, saveSettings } from '../src/platform/storage.js';

function setupRepoRootDom(): void {
  window.history.replaceState(null, '', '/acme/project');
  document.body.innerHTML = `
    <main>
      <script type="application/json" data-target="react-app.embeddedData">
        ${JSON.stringify({
          payload: {
            repo: { ownerLogin: 'acme', name: 'project' },
            refInfo: { name: 'main' },
            codeViewRepoRoute: {
              path: '',
              tree: {
                items: [
                  { name: 'README.md', contentType: 'file' },
                  { name: 'README.ja.md', contentType: 'file' },
                  { name: 'README.zh-CN.md', contentType: 'file' },
                  { name: 'README.ko.md', contentType: 'file' },
                ],
              },
              overview: {
                overviewFiles: [{ path: 'README.md', preferredFileType: 'readme' }],
              },
            },
          },
        })}
      </script>

      <section id="repo-overview-card">
        <div class="overview-header">
          <ul role="tablist">
            <li role="presentation">
              <button role="tab" id="native-readme-tab" aria-selected="true">README</button>
            </li>
            <li role="presentation">
              <button role="tab" id="native-license-tab" aria-selected="false">MIT license</button>
            </li>
          </ul>
          <div class="header-actions">
            <button aria-label="Outline">TOC</button>
            <a id="native-edit-link" href="/acme/project/edit/main/README.md">Edit</a>
          </div>
        </div>
        <div class="overview-body">
          <article class="markdown-body entry-content" id="native-readme-article">
            <h1>English README</h1>
            <p><a href="./docs/guide.md" id="english-guide-link">Read Guide</a></p>
          </article>
        </div>
      </section>
    </main>
  `;
}

describe('platform manifest and storage', () => {
  it('generates Chrome and Firefox MV3 manifests with proper browser-specific settings', () => {
    const chromeManifest = createManifest('chrome', '0.1.0');
    expect(chromeManifest.manifest_version).toBe(3);
    expect(chromeManifest.default_locale).toBe('en');
    expect(chromeManifest.browser_specific_settings).toBeUndefined();
    expect(chromeManifest.permissions).toEqual(['storage']);

    const firefoxManifest = createManifest('firefox', '0.1.0');
    expect(firefoxManifest.default_locale).toBe('en');
    expect(firefoxManifest.browser_specific_settings?.gecko.id).toBe(
      'github-readme-switcher@kyonshi.com',
    );
  });

  it('keeps en/ja locale message catalogs in sync and applies i18n to DOM elements', () => {
    const enMessages = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/_locales/en/messages.json'), 'utf8'),
    ) as Record<string, { message: string }>;
    const jaMessages = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/_locales/ja/messages.json'), 'utf8'),
    ) as Record<string, { message: string }>;

    expect(Object.keys(jaMessages).sort()).toEqual(Object.keys(enMessages).sort());
    for (const [key, entry] of Object.entries(enMessages)) {
      expect(entry.message.trim().length).toBeGreaterThan(0);
      expect(jaMessages[key]?.message.trim().length).toBeGreaterThan(0);
    }

    // Without extension runtime, falls back to English defaults
    expect(getMessage('popup_saved')).toBe('Saved');

    // With chrome.i18n mocked to Japanese, applyI18n updates text, aria-label, and document lang
    (globalThis as unknown as Record<string, unknown>).chrome = {
      i18n: {
        getUILanguage: () => 'ja',
        getMessage: (key: string) => jaMessages[key]?.message ?? '',
      },
    };

    try {
      document.body.innerHTML = `
        <span id="badge" data-i18n="popup_saved">Saved</span>
        <ul id="list" aria-label="Preferred languages list" data-i18n-aria-label="popup_preferred_langs_aria"></ul>
      `;
      applyI18n(document);
      expect(document.documentElement.lang).toBe('ja');
      expect(document.getElementById('badge')?.textContent).toBe('保存済み');
      expect(document.getElementById('list')?.getAttribute('aria-label')).toBe('優先言語リスト');
    } finally {
      delete (globalThis as unknown as Record<string, unknown>).chrome;
      document.body.innerHTML = '';
    }
  });

  it('normalizes and persists settings across WebExtension Promise and Chromium callback storage APIs', async () => {
    const store: Record<string, unknown> = {};
    (globalThis as unknown as Record<string, unknown>).chrome = {
      storage: {
        sync: {
          get: (_keys: unknown, cb?: (items: Record<string, unknown>) => void) => {
            cb?.({ ...store });
          },
          set: (items: Record<string, unknown>, cb?: () => void) => {
            Object.assign(store, items);
            cb?.();
          },
        },
      },
    };

    const updated = await saveSettings({
      autoSwitch: false,
      preferredLanguages: ['JP', 'zh_CN', 'invalid_code'],
      maxDirectTabs: 3,
      showCopyPathButton: false,
      showOpenFileButton: true,
    });
    expect(updated).toEqual({
      autoSwitch: false,
      preferredLanguages: ['ja', 'zh-cn'],
      maxDirectTabs: 3,
      showCopyPathButton: false,
      showOpenFileButton: true,
    });

    const loaded = await loadSettings();
    expect(loaded).toEqual(updated);

    delete (globalThis as unknown as Record<string, unknown>).chrome;
    expect(normalizeSettings(null, updated)).toEqual(updated);

    // Legacy stored settings without button visibility fields default to true
    expect(
      normalizeSettings({
        autoSwitch: false,
        preferredLanguages: ['ja'],
        maxDirectTabs: 1,
      }),
    ).toEqual({
      autoSwitch: false,
      preferredLanguages: ['ja'],
      maxDirectTabs: 1,
      showCopyPathButton: true,
      showOpenFileButton: true,
    });
  });
});

describe('ReadmeExtensionController integration', () => {
  let controller: ReadmeExtensionController | null = null;

  beforeEach(() => {
    setupRepoRootDom();
  });

  afterEach(() => {
    controller?.stop();
    controller = null;
    document.body.innerHTML = '';
  });

  it('auto-switches to preferred README (JA), intercepts inline .md clicks, and preserves React DOM on native tab switches', async () => {
    const pages: Record<string, string> = {
      'https://github.com/acme/project/blob/main/README.ja.md': `
        <article class="markdown-body">
          <h1>日本語 README</h1>
          <a id="ja-inline-doc" href="./docs/setup.md">セットアップ手順</a>
        </article>
      `,
      'https://github.com/acme/project/blob/main/docs/setup.md': `
        <article class="markdown-body">
          <h1>セットアップ手順</h1>
          <a id="nested-next" href="./advanced.md">応用編</a>
        </article>
      `,
    };

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = pages[url];
      if (!body) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch as typeof fetch;

    try {
      const fetcher = new MarkdownFetcher();
      controller = new ReadmeExtensionController({
        doc: document,
        win: window,
        fetcher,
        getSettings: async () => ({
          autoSwitch: true,
          preferredLanguages: ['ja'],
          maxDirectTabs: 2,
          showCopyPathButton: true,
          showOpenFileButton: true,
        }),
      });

      await controller.start();

      // Wait for initial auto-switch async render
      await vi.waitFor(() => {
        const viewer = document.querySelector<HTMLElement>('[data-gh-readme-ext-viewer]');
        expect(viewer?.hidden).toBe(false);
        expect(viewer?.textContent).toContain('日本語 README');
      });

      // Verify hybrid tabs: README (JA) as direct tab, ZH-CN & KO in 🌐 overflow dropdown
      const directTabs = document.querySelectorAll(
        '[data-gh-readme-ext-ui="tab-item"] > button, [data-gh-readme-ext-ui="tab-item"] > a',
      );
      expect(directTabs).toHaveLength(1);
      expect(directTabs[0]?.textContent).toBe('README (JA)');
      expect(directTabs[0]?.getAttribute('aria-selected')).toBe('true');

      const dropdownItems = document.querySelectorAll('.gh-readme-ext-dropdown-item');
      expect(dropdownItems).toHaveLength(2);

      // Verify URL replaced to ?md=README.ja.md and Edit link synced
      expect(window.location.search).toBe('?md=README.ja.md');
      expect(document.getElementById('native-edit-link')?.getAttribute('href')).toBe(
        '/acme/project/edit/main/README.ja.md',
      );

      // Verify native React article children were NOT mutated (only hidden via attribute)
      const nativeArticle = document.getElementById('native-readme-article')!;
      expect(nativeArticle.getAttribute('data-gh-readme-ext-native-hidden')).toBe('true');
      expect(nativeArticle.querySelector('h1')?.textContent).toBe('English README');

      // Click inline `.md` link inside Japanese README -> switches inline to docs/setup.md
      const inlineLink = document.getElementById('ja-inline-doc') as HTMLAnchorElement;
      inlineLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));

      await vi.waitFor(() => {
        const viewer = document.querySelector<HTMLElement>('[data-gh-readme-ext-viewer]');
        expect(viewer?.querySelector('#nested-next')).not.toBeNull();
      });

      expect(window.location.search).toBe('?md=docs%2Fsetup.md');
      expect(document.querySelector('.gh-readme-ext-path-link')?.textContent).toBe('docs/setup.md');
      // Relative link inside docs/setup.md should be rewritten against docs/
      expect(document.getElementById('nested-next')?.getAttribute('href')).toBe(
        '/acme/project/blob/main/docs/advanced.md',
      );

      // Click native MIT license tab -> hides custom viewer & clears ?md= cleanly
      document.getElementById('native-license-tab')!.click();
      expect(document.querySelector<HTMLElement>('[data-gh-readme-ext-viewer]')?.hidden).toBe(true);
      expect(window.location.search).toBe('');
      expect(document.getElementById('native-edit-link')?.getAttribute('href')).toBe(
        '/acme/project/edit/main/README.md',
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('supports subdirectory /tree/{ref}/{dir} README previews and Turbo SPA re-mounts', async () => {
    window.history.replaceState(null, '', '/acme/project/tree/main/packages/core');
    document.body.innerHTML = `
      <main>
        <div class="react-directory-filename-column">
          <a href="/acme/project/blob/main/packages/core/README.md">README.md</a>
          <a href="/acme/project/blob/main/packages/core/README.ja.md">README.ja.md</a>
        </div>
        <div class="Box">
          <div class="Box-header">
            <div class="box-title">README.md</div>
            <div class="box-actions">
              <a href="/acme/project/edit/main/packages/core/README.md">Edit</a>
            </div>
          </div>
          <div class="Box-body">
            <article class="markdown-body"><h1>Core Package</h1></article>
          </div>
        </div>
      </main>
    `;

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      return new Response('<article class="markdown-body"><h1>コアパッケージ</h1></article>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }) as unknown as typeof fetch;

    try {
      controller = new ReadmeExtensionController({
        doc: document,
        win: window,
        fetcher: new MarkdownFetcher(),
        getSettings: async () => ({
          autoSwitch: false,
          preferredLanguages: ['ja'],
          maxDirectTabs: 2,
          showCopyPathButton: true,
          showOpenFileButton: true,
        }),
      });

      await controller.start();

      // Synthetic tab bar [README] [README (JA)] should be injected in subdirectory header
      const tabs = document.querySelectorAll('.gh-readme-ext-subdir-tablist .gh-readme-ext-tab');
      expect(tabs).toHaveLength(2);
      expect(tabs[0]?.textContent).toBe('README');
      expect(tabs[1]?.textContent).toBe('README (JA)');

      // Simulate Turbo before-cache + turbo:load re-render
      document.dispatchEvent(new Event('turbo:before-cache'));
      expect(document.querySelectorAll('[data-gh-readme-ext-ui]')).toHaveLength(0);

      document.dispatchEvent(new Event('turbo:load'));
      await vi.waitFor(() => {
        const remounted = document.querySelectorAll('.gh-readme-ext-subdir-tablist .gh-readme-ext-tab');
        expect(remounted).toHaveLength(2);
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('preserves MIT license tab, clones Primer UnderlineNav classes with valid SVG namespace, and blocks inner SharedMarkdownContent navigation on live GitHub DOM', async () => {
    window.history.replaceState(null, '', '/otnc/skills_fix-unnatural-line-breaks');
    document.body.innerHTML = `
      <main id="js-repo-pjax-container">
        <turbo-frame id="repo-content-turbo-frame">
          <react-app app-name="code-view" data-data-router-enabled="true">
            <div data-target="react-app.reactRoot">
              <div class="Box_1__CzsAnb">
                <div itemscope itemtype="https://schema.org/abstract" class="Box_3__Na7qEQ">
                  <nav class="prc-UnderlineNav-UnderlineWrapper-GWONT" aria-label="Repository files" data-variant="inset" data-overflow-mode="wrap" data-hide-icons-breakpoint="medium">
                    <ul class="prc-UnderlineNav-ItemsList-oj8gN" role="list">
                      <li role="presentation" aria-hidden="true" class="prc-UnderlineNav-WrapSpacer--aLgz"></li>
                      <li class="prc-UnderlineNav-UnderlineNavItem-syRjR">
                        <a href="#" aria-current="page" data-telemetry-action="repo.overview.view_readme" class="prc-components-UnderlineItem-7fP-n">
                          <span data-component="icon" class="prc-LeadingVisual-abc"><svg xmlns="http://www.w3.org/2000/svg" class="octicon octicon-book" width="16" height="16"></svg></span>
                          <span data-component="text" data-content="README">README</span>
                        </a>
                      </li>
                      <li class="prc-UnderlineNav-UnderlineNavItem-syRjR" id="mit-license-li">
                        <a href="#" data-telemetry-action="repo.overview.view_license" class="prc-components-UnderlineItem-7fP-n" id="mit-license-link">
                          <span data-component="icon" class="prc-LeadingVisual-abc"><svg xmlns="http://www.w3.org/2000/svg" class="octicon octicon-law" width="16" height="16"></svg></span>
                          <span data-component="text" data-content="MIT license">MIT license</span>
                        </a>
                      </li>
                    </ul>
                  </nav>
                  <div class="readmeHeaderSlot__EGBTUW" id="copilot-header-slot">
                    <button type="button" id="copilot-btn" aria-label="Ask Copilot about this repository">Copilot</button>
                  </div>
                  <button type="button" aria-label="Outline" id="outline-btn">Outline</button>
                </div>
                <div class="Box_2__zaRucd">
                  <div class="SharedMarkdownContent__JRRdYK" id="shared-md-wrapper">
                    <article class="markdown-body entry-content container-lg">
                      <h1>fix-unnatural-line-breaks</h1>
                      <p><a id="ja-link" href="/otnc/skills_fix-unnatural-line-breaks/blob/main/README.ja.md">日本語</a></p>
                    </article>
                  </div>
                </div>
              </div>
            </div>
          </react-app>
        </turbo-frame>
      </main>
    `;

    // Simulate GitHub's inner SharedMarkdownContent & document capture navigation handlers
    const githubNavigationSpy = vi.fn();
    document.getElementById('shared-md-wrapper')!.addEventListener('click', githubNavigationSpy);
    document.addEventListener('click', githubNavigationSpy, true);

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      return new Response('<article class="markdown-body"><h1>不自然な改行を修正</h1></article>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }) as unknown as typeof fetch;

    try {
      controller = new ReadmeExtensionController({
        doc: document,
        win: window,
        fetcher: new MarkdownFetcher(),
        getSettings: async () => ({
          autoSwitch: false,
          preferredLanguages: ['ja'],
          maxDirectTabs: 2,
          showCopyPathButton: true,
          showOpenFileButton: true,
        }),
      });

      await controller.start();

      // 1. Native <nav> and MIT license tab MUST remain visible (not hidden as a fake subdir title!)
      const nav = document.querySelector('nav[aria-label="Repository files"]')!;
      expect(nav.hasAttribute('data-gh-readme-ext-hidden-title')).toBe(false);
      expect(document.getElementById('mit-license-li')).not.toBeNull();

      // 2. Injected README (JA) tab must sit inside <ul role="list">, clone Primer classes, and have real SVG namespace
      const injectedLi = document.querySelector<HTMLLIElement>('li[data-gh-readme-ext-ui="tab-item"]')!;
      expect(injectedLi).not.toBeNull();
      expect(injectedLi.className).toContain('prc-UnderlineNav-UnderlineNavItem-syRjR');

      const injectedAnchor = injectedLi.querySelector('a')!;
      expect(injectedAnchor.className).toContain('prc-components-UnderlineItem-7fP-n');
      expect(injectedAnchor.textContent).toBe('README (JA)');

      const injectedSvg = injectedAnchor.querySelector('svg')!;
      expect(injectedSvg).not.toBeNull();
      expect(injectedSvg.namespaceURI).toBe('http://www.w3.org/2000/svg');

      // 3. Clicking the `日本語` link inside README must switch inline AND prevent GitHub's capture/bubble routers from firing
      const jaLink = document.getElementById('ja-link')!;
      const clickEv = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
      jaLink.dispatchEvent(clickEv);

      expect(clickEv.defaultPrevented).toBe(true);
      expect(githubNavigationSpy).not.toHaveBeenCalled();

      await vi.waitFor(() => {
        const viewer = document.querySelector<HTMLElement>('[data-gh-readme-ext-viewer]');
        expect(viewer?.hidden).toBe(false);
        expect(viewer?.textContent).toContain('不自然な改行を修正');
      });

      expect(injectedAnchor.getAttribute('aria-current')).toBe('page');
      // Custom viewer inherits Box_2__zaRucd padding class
      expect(document.querySelector('[data-gh-readme-ext-viewer]')?.className).toContain('Box_2__zaRucd');

      // Loading spinner MUST be hidden once Markdown finishes rendering
      const spinner = document.querySelector<HTMLElement>('.gh-readme-ext-spinner')!;
      expect(spinner.hidden).toBe(true);

      // Right-side 0-width status anchor MUST sit INSIDE readmeHeaderSlot right before Copilot button
      // (so Box_3__Na7qEQ's CSS Grid columns are never disturbed!)
      const statusAnchor = document.querySelector<HTMLElement>('[data-gh-readme-ext-ui="header-status"]')!;
      expect(statusAnchor.classList.contains('gh-readme-ext-header-status-anchor')).toBe(true);
      expect(statusAnchor.hidden).toBe(false);
      expect(statusAnchor.parentElement?.id).toBe('copilot-header-slot');
      expect(statusAnchor.nextElementSibling?.id).toBe('copilot-btn');

      // Clicking path badge copies relative path without duplicating Open file page navigation
      const writeTextSpy = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, { clipboard: { writeText: writeTextSpy } });
      const pathBtn = statusAnchor.querySelector<HTMLButtonElement>('.gh-readme-ext-path-link')!;
      expect(pathBtn.textContent).toBe('README.ja.md');
      pathBtn.click();
      expect(writeTextSpy).toHaveBeenCalledWith('README.ja.md');
      expect(pathBtn.textContent).toBe('Copied!');

      const openBlobLink = statusAnchor.querySelector<HTMLAnchorElement>('.gh-readme-ext-icon-btn')!;
      expect(openBlobLink.getAttribute('href')).toBe(
        '/otnc/skills_fix-unnatural-line-breaks/blob/main/README.ja.md',
      );
    } finally {
      document.removeEventListener('click', githubNavigationSpy, true);
      globalThis.fetch = origFetch;
    }
  });

  it('renders dynamic Outline (TOC) for README (JA) and restores header controls when switching from MIT license to README (JA)', async () => {
    window.history.replaceState(null, '', '/otnc/skills_fix-unnatural-line-breaks');
    document.body.innerHTML = `
      <main>
        <div class="Box_1__CzsAnb">
          <div class="Box_3__Na7qEQ" id="header-bar">
            <nav aria-label="Repository files">
              <ul role="list">
                <li>
                  <a href="#" aria-current="page" data-telemetry-action="repo.overview.view_readme" id="native-readme-a" class="prc-UnderlineItem">
                    <span data-component="text" data-content="README">README</span>
                  </a>
                </li>
                <li>
                  <a href="#" data-telemetry-action="repo.overview.view_license" id="native-license-a" class="prc-UnderlineItem">
                    <span data-component="text" data-content="MIT license">MIT license</span>
                  </a>
                </li>
              </ul>
            </nav>
            <div class="readmeHeaderSlot__EGBTUW" id="slot-1">
              <button type="button" aria-label="Ask Copilot about this repository">Copilot</button>
            </div>
            <button type="button" aria-label="Outline" id="outline-btn">Outline</button>
          </div>
          <div class="Box_2__zaRucd">
            <article class="markdown-body">
              <h1>English Title</h1>
              <p><a href="/otnc/skills_fix-unnatural-line-breaks/blob/main/README.ja.md">日本語</a></p>
            </article>
          </div>
        </div>
      </main>
    `;

    const headerBar = document.getElementById('header-bar')!;
    const nativeReadmeA = document.getElementById('native-readme-a')!;
    const nativeLicenseA = document.getElementById('native-license-a')!;
    const nativeOutlineSpy = vi.fn();

    // Simulate GitHub React unmounting `readmeHeaderSlot` & `Outline` on MIT license,
    // and re-mounting fresh nodes when native README tab is clicked.
    nativeLicenseA.addEventListener('click', (e) => {
      e.preventDefault();
      nativeReadmeA.removeAttribute('aria-current');
      nativeLicenseA.setAttribute('aria-current', 'page');
      document.getElementById('slot-1')?.remove();
      document.getElementById('outline-btn')?.remove();
    });

    nativeReadmeA.addEventListener('click', (e) => {
      e.preventDefault();
      nativeLicenseA.removeAttribute('aria-current');
      nativeReadmeA.setAttribute('aria-current', 'page');
      if (!headerBar.querySelector('[class*="readmeHeaderSlot"]')) {
        const freshSlot = document.createElement('div');
        freshSlot.className = 'readmeHeaderSlot__EGBTUW';
        freshSlot.id = 'slot-rehydrated';
        const copilot = document.createElement('button');
        copilot.type = 'button';
        copilot.id = 'copilot-rehydrated';
        freshSlot.appendChild(copilot);
        headerBar.appendChild(freshSlot);
      }
      if (!headerBar.querySelector('button[aria-label="Outline"]')) {
        const freshOutline = document.createElement('button');
        freshOutline.type = 'button';
        freshOutline.id = 'outline-btn';
        freshOutline.setAttribute('aria-label', 'Outline');
        freshOutline.addEventListener('click', nativeOutlineSpy);
        headerBar.appendChild(freshOutline);
      }
    });

    document.getElementById('outline-btn')!.addEventListener('click', nativeOutlineSpy);

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        `
          <article class="markdown-body">
            <div class="markdown-heading">
              <h1 class="heading-element">不自然な改行を修正</h1>
              <a class="anchor" id="user-content-不自然な改行を修正" href="#不自然な改行を修正"></a>
            </div>
            <div class="markdown-heading">
              <h2 class="heading-element">インストール</h2>
              <a class="anchor" id="user-content-インストール" href="#インストール"></a>
            </div>
            <div class="markdown-heading">
              <h2 class="heading-element">使い方</h2>
              <a class="anchor" id="user-content-使い方" href="#使い方"></a>
            </div>
          </article>
        `,
        { status: 200, headers: { 'content-type': 'text/html' } },
      );
    }) as unknown as typeof fetch;

    try {
      controller = new ReadmeExtensionController({
        doc: document,
        win: window,
        fetcher: new MarkdownFetcher(),
        getSettings: async () => ({
          autoSwitch: true,
          preferredLanguages: ['ja'],
          maxDirectTabs: 2,
          showCopyPathButton: true,
          showOpenFileButton: true,
        }),
      });

      await controller.start();

      await vi.waitFor(() => {
        expect(document.querySelector('[data-gh-readme-ext-viewer]')?.textContent).toContain('インストール');
      });

      // 1. Clicking Outline (≡) on README (JA) opens custom Japanese TOC instead of native English TOC
      document.getElementById('outline-btn')!.click();
      expect(nativeOutlineSpy).not.toHaveBeenCalled();

      const popover = document.querySelector<HTMLElement>('.gh-readme-ext-outline-popover')!;
      expect(popover).not.toBeNull();
      const items = Array.from(popover.querySelectorAll('.gh-readme-ext-outline-item'));
      expect(items.map((el) => el.textContent)).toEqual([
        '不自然な改行を修正',
        'インストール',
        '使い方',
      ]);

      // Filter input narrows down items
      const filterInput = popover.querySelector<HTMLInputElement>('.gh-readme-ext-outline-input')!;
      filterInput.value = '使い';
      filterInput.dispatchEvent(new Event('input'));
      const filteredItems = Array.from(popover.querySelectorAll<HTMLButtonElement>('.gh-readme-ext-outline-item'));
      expect(filteredItems).toHaveLength(1);
      expect(filteredItems[0]?.textContent).toBe('使い方');

      // Clicking a filtered heading closes popover and updates URL hash
      filteredItems[0]!.click();
      expect(document.querySelector('.gh-readme-ext-outline-popover')).toBeNull();
      expect(decodeURIComponent(window.location.hash)).toBe('#使い方');

      // 2. Switch to MIT license (React unmounts Outline & readmeHeaderSlot), then click README (JA) directly
      nativeLicenseA.click();
      expect(document.getElementById('outline-btn')).toBeNull();

      const jaTab = document.querySelector<HTMLElement>('li[data-gh-readme-ext-ui="tab-item"] a')!;
      jaTab.click();

      await vi.waitFor(() => {
        // React's README header controls (Outline & fresh readmeHeaderSlot) MUST be restored!
        expect(document.getElementById('outline-btn')).not.toBeNull();
        const statusAnchor = document.querySelector<HTMLElement>('[data-gh-readme-ext-ui="header-status"]')!;
        expect(statusAnchor.parentElement?.id).toBe('slot-rehydrated');
        expect(statusAnchor.hidden).toBe(false);
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('toggles copy path and open file page header buttons independently via settings while preserving Edit link sync', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      return new Response('<article class="markdown-body"><h1>日本語 README</h1></article>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }) as unknown as typeof fetch;

    const settingsListeners: Array<(next: ExtensionSettings) => void> = [];
    const emitSettings = (next: ExtensionSettings): void => {
      for (const listener of settingsListeners) {
        listener(next);
      }
    };

    try {
      controller = new ReadmeExtensionController({
        doc: document,
        win: window,
        fetcher: new MarkdownFetcher(),
        getSettings: async () => ({
          autoSwitch: true,
          preferredLanguages: ['ja'],
          maxDirectTabs: 2,
          showCopyPathButton: false,
          showOpenFileButton: true,
        }),
        subscribeSettings: (listener) => {
          settingsListeners.push(listener);
          return () => {
            const idx = settingsListeners.indexOf(listener);
            if (idx >= 0) settingsListeners.splice(idx, 1);
          };
        },
      });

      await controller.start();

      // 1. Only open file page button visible
      await vi.waitFor(() => {
        const viewer = document.querySelector<HTMLElement>('[data-gh-readme-ext-viewer]');
        expect(viewer?.hidden).toBe(false);
      });

      let statusAnchor = document.querySelector<HTMLElement>('[data-gh-readme-ext-ui="header-status"]')!;
      expect(statusAnchor.hidden).toBe(false);
      expect(statusAnchor.querySelector<HTMLElement>('.gh-readme-ext-path-link')?.hidden).toBe(true);
      expect(statusAnchor.querySelector<HTMLElement>('.gh-readme-ext-icon-btn')?.hidden).toBe(false);
      expect(document.getElementById('native-edit-link')?.getAttribute('href')).toBe(
        '/acme/project/edit/main/README.ja.md',
      );

      // 2. Both buttons hidden -> status anchor hidden after load, Edit link still synced
      emitSettings({
        autoSwitch: true,
        preferredLanguages: ['ja'],
        maxDirectTabs: 2,
        showCopyPathButton: false,
        showOpenFileButton: false,
      });

      await vi.waitFor(() => {
        statusAnchor = document.querySelector<HTMLElement>('[data-gh-readme-ext-ui="header-status"]')!;
        expect(statusAnchor.hidden).toBe(true);
        expect(statusAnchor.querySelector<HTMLElement>('.gh-readme-ext-path-link')?.hidden).toBe(true);
        expect(statusAnchor.querySelector<HTMLElement>('.gh-readme-ext-icon-btn')?.hidden).toBe(true);
      });
      expect(document.getElementById('native-edit-link')?.getAttribute('href')).toBe(
        '/acme/project/edit/main/README.ja.md',
      );

      // 3. Only copy path button visible
      emitSettings({
        autoSwitch: true,
        preferredLanguages: ['ja'],
        maxDirectTabs: 2,
        showCopyPathButton: true,
        showOpenFileButton: false,
      });

      await vi.waitFor(() => {
        statusAnchor = document.querySelector<HTMLElement>('[data-gh-readme-ext-ui="header-status"]')!;
        expect(statusAnchor.hidden).toBe(false);
        expect(statusAnchor.querySelector<HTMLElement>('.gh-readme-ext-path-link')?.hidden).toBe(false);
        expect(statusAnchor.querySelector<HTMLElement>('.gh-readme-ext-icon-btn')?.hidden).toBe(true);
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
