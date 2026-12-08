import { describe, expect, it, vi } from 'vitest';
import {
  extractRawMarkdownHtml,
  MarkdownFetcher,
  sanitizeAndPrepareMarkdownElement,
} from '../src/core/fetcher.js';
import type { RepoContext } from '../src/core/resolver.js';
import { buildUrlForRoute, InlineHistoryRouter, parseRouteFromUrl } from '../src/core/router.js';

const context: RepoContext = {
  owner: 'acme',
  repo: 'demo',
  ref: 'main',
  currentDir: '',
  defaultReadmePath: 'README.md',
};

describe('fetcher', () => {
  it('extracts richText from modern GitHub React embeddedData script blocks', () => {
    const payload = {
      payload: {
        blob: {
          richText: '<article class="markdown-body"><h1>こんにちは</h1><p>本文</p></article>',
        },
      },
    };
    const html = `
      <!doctype html>
      <html>
        <body>
          <div id="react-app"></div>
          <script type="application/json" data-target="react-app.embeddedData">${JSON.stringify(payload)}</script>
        </body>
      </html>
    `;

    const extracted = extractRawMarkdownHtml(html);
    expect(extracted).toContain('<h1>こんにちは</h1>');
  });

  it('falls back to SSR article.markdown-body when embeddedData is absent', () => {
    const html = `
      <html><body>
        <div class="Box-body"><article class="markdown-body"><h2>SSR Guide</h2></article></div>
      </body></html>
    `;
    expect(extractRawMarkdownHtml(html)).toContain('<h2>SSR Guide</h2>');
  });

  it('strips scripts, inline handlers, javascript: URLs, and untrusted iframes while preserving Mermaid viewscreen', () => {
    const dirty = `
      <article class="markdown-body">
        <h1 onclick="alert(1)">Title</h1>
        <script>window.pwned = true;</script>
        <a href="javascript:alert(2)" id="bad-link">Click</a>
        <a href="./other.md" id="good-link">Other</a>
        <img src="./pic.png" onerror="alert(3)" id="img" />
        <iframe src="https://evil.example.com/frame"></iframe>
        <iframe src="https://viewscreen.githubusercontent.com/markdown/mermaid?id=1"></iframe>
      </article>
    `;

    const cleanEl = sanitizeAndPrepareMarkdownElement(dirty, context, 'docs/intro.md', 'main', document);

    expect(cleanEl.querySelector('script')).toBeNull();
    expect(cleanEl.querySelector('h1')?.hasAttribute('onclick')).toBe(false);
    expect(cleanEl.querySelector('#bad-link')?.hasAttribute('href')).toBe(false);
    expect(cleanEl.querySelector('#img')?.hasAttribute('onerror')).toBe(false);
    expect(cleanEl.querySelector('#img')?.getAttribute('src')).toBe('/acme/demo/raw/main/docs/pic.png');
    expect(cleanEl.querySelector('#good-link')?.getAttribute('href')).toBe(
      '/acme/demo/blob/main/docs/other.md',
    );

    const iframes = cleanEl.querySelectorAll('iframe');
    expect(iframes).toHaveLength(1);
    expect(iframes[0]?.getAttribute('src')).toContain('https://viewscreen.githubusercontent.com/');
  });

  it('caches fetched Markdown in memory to avoid redundant network requests', async () => {
    const fetcher = new MarkdownFetcher();
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': 'text/html' }),
      text: async () => '<article class="markdown-body"><p>Cached content</p></article>',
    });

    const first = await fetcher.fetchMarkdownElement({
      context,
      path: 'README.ja.md',
      fetchImpl: mockFetch as unknown as typeof fetch,
      origin: 'https://github.com',
    });
    expect(first.fromCache).toBe(false);
    expect(first.element.textContent).toContain('Cached content');

    const second = await fetcher.fetchMarkdownElement({
      context,
      path: 'README.ja.md',
      fetchImpl: mockFetch as unknown as typeof fetch,
      origin: 'https://github.com',
    });
    expect(second.fromCache).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('router', () => {
  it('parses and builds ?md= query URLs cleanly while preserving #hash and unrelated params', () => {
    const url = new URL('https://github.com/acme/demo?tab=readme-ov-file&md=docs%2Fsetup.md#install');
    const parsed = parseRouteFromUrl(url, context);
    expect(parsed).toEqual({
      path: 'docs/setup.md',
      ref: 'main',
      hash: '#install',
      isDefault: false,
    });

    const backToDefault = buildUrlForRoute(
      url,
      { path: 'README.md', ref: 'main', hash: '', isDefault: true },
      context,
    );
    expect(backToDefault.toString()).toBe('https://github.com/acme/demo?tab=readme-ov-file');
  });

  it('uses replaceState for auto-switch and intercepts same-pathname popstate in capture phase', () => {
    window.history.replaceState(null, '', '/acme/demo');
    const onRouteChange = vi.fn();
    const router = new InlineHistoryRouter(context, onRouteChange, window);

    // Initial auto-switch uses replace mode
    router.navigate(
      { path: 'README.ja.md', ref: 'main', hash: '', isDefault: false },
      { mode: 'replace', autoSwitched: true },
    );
    expect(window.location.search).toBe('?md=README.ja.md');

    // User click uses push mode
    router.navigate({ path: 'docs/guide.md', ref: 'main', hash: '#top', isDefault: false }, { mode: 'push' });
    expect(window.location.search).toBe('?md=docs%2Fguide.md');
    expect(window.location.hash).toBe('#top');

    // Simulate browser Back popstate on the same pathname; downstream Turbo listener must NOT fire
    const downstreamTurboListener = vi.fn();
    window.addEventListener('popstate', downstreamTurboListener);

    window.history.replaceState(
      { ghReadmeExt: { pathname: '/acme/demo', path: 'README.ja.md', ref: 'main' } },
      '',
      '/acme/demo?md=README.ja.md',
    );
    const popEvent = new PopStateEvent('popstate', {
      state: { ghReadmeExt: { pathname: '/acme/demo', path: 'README.ja.md', ref: 'main' } },
    });
    window.dispatchEvent(popEvent);

    expect(onRouteChange).toHaveBeenCalledWith({
      path: 'README.ja.md',
      ref: 'main',
      hash: '',
      isDefault: false,
    });
    expect(downstreamTurboListener).not.toHaveBeenCalled();

    window.removeEventListener('popstate', downstreamTurboListener);
    router.destroy();
  });
});
