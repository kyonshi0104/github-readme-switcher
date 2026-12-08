import {
  isDefaultTarget,
  isSameRepoPath,
  type RepoContext,
  type ResolvedMarkdownTarget,
  resolveMarkdownTarget,
} from './resolver.js';
import type { RouteTarget } from './router.js';

export interface ActiveFileInfo {
  path: string;
  ref: string;
}

export interface LinkInterceptionCallbacks {
  getContext: () => RepoContext | null;
  getActiveFile: () => ActiveFileInfo;
  /** Handles same-document `#hash` clicks. Returns true when handled and event propagation should be stopped. */
  onHashLink: (hash: string) => boolean;
  /** Handles clicks targeting a `#hash` inside the currently displayed Markdown file. */
  onSameFileHashRoute: (route: RouteTarget) => void;
  /** Handles clicks targeting a same-repo Markdown file to render inline. */
  onMarkdownRoute: (route: RouteTarget, blobUrl: string) => void;
}

export function toRoute(resolved: ResolvedMarkdownTarget, context: RepoContext): RouteTarget {
  const isDefault = isDefaultTarget(resolved.path, resolved.ref, context);
  return {
    path: isDefault ? context.defaultReadmePath : resolved.path,
    ref: resolved.ref,
    hash: resolved.hash,
    isDefault,
  };
}

/**
 * Intercepts clicks on Markdown links inside `overviewRoot` during the `window` capture phase
 * so GitHub's inner Markdown listener, React Data Router, and Turbo do not navigate away.
 */
export function bindMarkdownLinkInterception(
  win: Window,
  overviewRoot: HTMLElement,
  signal: AbortSignal,
  callbacks: LinkInterceptionCallbacks,
): void {
  // CRITICAL: Listen on `window` in CAPTURE phase (`capture: true`) and call
  // `stopImmediatePropagation()` so neither GitHub's inner `SharedMarkdownContent` link listener,
  // React Data Router (`react-app`), nor Turbo (`turbo-frame`) receives the click event.
  win.addEventListener(
    'click',
    (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }

      const targetEl = event.target as HTMLElement | null;
      if (!targetEl || !overviewRoot.contains(targetEl)) return;
      if (
        targetEl.closest(
          '[data-gh-readme-ext-header], [data-gh-readme-ext-ui="tablist"], [data-gh-readme-ext-ui="tab-item"], [data-gh-readme-ext-ui="header-status"]',
        )
      ) {
        return;
      }

      const anchor = targetEl.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || !overviewRoot.contains(anchor)) return;

      const inMarkdown = anchor.closest('.markdown-body, [data-gh-readme-ext-viewer]');
      const context = callbacks.getContext();
      if (!inMarkdown || !context) return;

      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;

      const rawHref = anchor.getAttribute('href') ?? '';
      if (!rawHref) return;

      if (rawHref.startsWith('#')) {
        if (callbacks.onHashLink(rawHref)) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
        }
        return;
      }

      const activeFile = callbacks.getActiveFile();
      const resolved = resolveMarkdownTarget(rawHref, context, activeFile.path, win.location.origin);
      if (!resolved) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      const route = toRoute(resolved, context);

      if (isSameRepoPath(resolved.path, activeFile.path) && resolved.ref === activeFile.ref && resolved.hash) {
        callbacks.onSameFileHashRoute(route);
        return;
      }

      callbacks.onMarkdownRoute(route, resolved.blobUrl);
    },
    { capture: true, signal },
  );
}
