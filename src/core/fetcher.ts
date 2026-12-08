import { findDeep, parseEmbeddedPayloads } from './github/embedded-data.js';
import { buildBlobUrl, type RepoContext, rewriteRelativeUrlsInElement } from './resolver.js';

export interface FetchMarkdownOptions {
  context: RepoContext;
  path: string;
  ref?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  origin?: string;
}

const MAX_CACHE_ENTRIES = 30;
const ALLOWED_IFRAME_ORIGINS = ['https://viewscreen.githubusercontent.com'];
const RICH_TEXT_PRIORITY_KEYS = ['payload', 'blob', 'codeViewBlobLayoutRoute', 'readme', 'overview'] as const;

function findRichTextInPayload(node: unknown): string | null {
  return (
    findDeep(
      node,
      (rec) => (typeof rec.richText === 'string' && rec.richText.trim().length > 0 ? rec.richText : undefined),
      6,
      { priorityKeys: RICH_TEXT_PRIORITY_KEYS },
    ) ?? null
  );
}

/**
 * Extracts raw rendered Markdown HTML from a GitHub `/blob/{ref}/{path}` response document
 * (supports both SSR `.markdown-body` and React `embeddedData` JSON `richText` payloads).
 */
export function extractRawMarkdownHtml(responseText: string, contentType = 'text/html'): string | null {
  const trimmed = responseText.trim();
  if (!trimmed) return null;

  // 1. Direct JSON payload
  if (contentType.includes('application/json') || trimmed.startsWith('{')) {
    try {
      const parsedJson = JSON.parse(trimmed) as unknown;
      const richText = findRichTextInPayload(parsedJson);
      if (richText) return richText;
    } catch {
      // Fall through to HTML parsing
    }
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, 'text/html');

  // 2. Check embedded React data scripts first (modern GitHub `/blob/...` view)
  for (const parsed of parseEmbeddedPayloads(doc)) {
    const richText = findRichTextInPayload(parsed);
    if (richText) return richText;
  }

  // 3. SSR / standard HTML `.markdown-body` container
  const article =
    doc.querySelector<HTMLElement>('article.markdown-body') ??
    doc.querySelector<HTMLElement>('[data-testid="markdown-body"].markdown-body, .Box-body .markdown-body') ??
    doc.querySelector<HTMLElement>('.markdown-body');

  if (article && article.innerHTML.trim().length > 0) {
    return article.outerHTML;
  }

  return null;
}

/**
 * Sanitizes extracted GitHub Markdown HTML (removing scripts, dangerous embeds, and inline event handlers)
 * and rewrites relative links / images against the file's directory.
 */
export function sanitizeAndPrepareMarkdownElement(
  rawHtml: string,
  context: RepoContext,
  filePath: string,
  ref: string,
  targetDoc: Document = document,
): HTMLElement {
  const parser = new DOMParser();
  const parsed = parser.parseFromString(rawHtml, 'text/html');

  // Remove active script/object/embed/base/meta/form elements
  const forbidden = parsed.body.querySelectorAll('script, object, embed, base, meta, link[rel="import"]');
  for (const el of forbidden) {
    el.remove();
  }

  // Only permit GitHub's official viewscreen iframes (Mermaid / GeoJSON / STL embeds)
  const iframes = parsed.body.querySelectorAll<HTMLIFrameElement>('iframe');
  for (const iframe of iframes) {
    const src = iframe.getAttribute('src') ?? '';
    const allowed = ALLOWED_IFRAME_ORIGINS.some((origin) => src.startsWith(`${origin}/`));
    if (!allowed) {
      iframe.remove();
    }
  }

  // Strip inline event handler attributes (onclick, onerror, onload, etc.) and javascript: URLs
  const allElements = parsed.body.querySelectorAll('*');
  for (const el of allElements) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if (
        (name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action') &&
        /^\s*javascript:/i.test(attr.value)
      ) {
        el.removeAttribute(attr.name);
      }
    }
  }

  // Ensure outer wrapper is an `<article class="markdown-body ...">` element
  let rootArticle: HTMLElement;
  const firstChild = parsed.body.firstElementChild as HTMLElement | null;
  if (firstChild && parsed.body.children.length === 1 && firstChild.classList.contains('markdown-body')) {
    rootArticle = firstChild;
  } else {
    rootArticle = parsed.createElement('article');
    rootArticle.className = 'markdown-body entry-content container-lg';
    while (parsed.body.firstChild) {
      rootArticle.appendChild(parsed.body.firstChild);
    }
  }

  rootArticle.setAttribute('data-gh-readme-ext-rendered', 'true');
  rewriteRelativeUrlsInElement(rootArticle, context, filePath, ref);

  return targetDoc.importNode(rootArticle, true);
}

export class MarkdownFetcher {
  private readonly cache = new Map<string, string>();
  private readonly inflight = new Map<string, Promise<string>>();
  private readonly maxEntries: number;

  constructor(maxEntries = MAX_CACHE_ENTRIES) {
    this.maxEntries = maxEntries;
  }

  private makeKey(owner: string, repo: string, ref: string, path: string): string {
    return `${owner.toLowerCase()}/${repo.toLowerCase()}@${ref}:${path}`;
  }

  private setCache(key: string, html: string): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, html);
  }

  async fetchMarkdownElement(
    options: FetchMarkdownOptions,
    targetDoc: Document = document,
  ): Promise<{ element: HTMLElement; fromCache: boolean }> {
    const ref = options.ref ?? options.context.ref;
    const key = this.makeKey(options.context.owner, options.context.repo, ref, options.path);

    const cachedRaw = this.cache.get(key);
    if (cachedRaw !== undefined) {
      // Refresh LRU order
      this.setCache(key, cachedRaw);
      const element = sanitizeAndPrepareMarkdownElement(
        cachedRaw,
        options.context,
        options.path,
        ref,
        targetDoc,
      );
      return { element, fromCache: true };
    }

    const fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    const origin = options.origin ?? (typeof location !== 'undefined' ? location.origin : 'https://github.com');
    const url = `${origin}${buildBlobUrl(options.context.owner, options.context.repo, ref, options.path)}`;

    let pending = options.signal ? undefined : this.inflight.get(key);
    if (!pending) {
      const reqPromise = (async () => {
        const response = await fetchFn(url, {
          method: 'GET',
          credentials: 'same-origin',
          headers: {
            Accept: 'text/html, application/xhtml+xml',
          },
          signal: options.signal,
        });

        if (!response.ok) {
          throw new Error(`Failed to fetch Markdown (${response.status} ${response.statusText})`);
        }

        const contentType = response.headers.get('content-type') ?? 'text/html';
        const bodyText = await response.text();
        const extracted = extractRawMarkdownHtml(bodyText, contentType);
        if (!extracted) {
          throw new Error(`No rendered Markdown found at ${options.path}`);
        }

        this.setCache(key, extracted);
        return extracted;
      })();

      if (!options.signal) {
        this.inflight.set(key, reqPromise);
        void reqPromise.finally(() => {
          this.inflight.delete(key);
        });
      }
      pending = reqPromise;
    }

    const rawHtml = await pending;
    const element = sanitizeAndPrepareMarkdownElement(
      rawHtml,
      options.context,
      options.path,
      ref,
      targetDoc,
    );
    return { element, fromCache: false };
  }
}
