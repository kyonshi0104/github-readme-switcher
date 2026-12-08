import { isDefaultTarget, isMarkdownPath, normalizeRepoPath, type RepoContext } from './resolver.js';

export const QUERY_PARAM_MD = 'md';
export const QUERY_PARAM_REF = 'md_ref';

export interface RouteTarget {
  /** Repo-relative path to display (equals context.defaultReadmePath for default view) */
  path: string;
  /** Git ref */
  ref: string;
  /** Optional heading anchor hash (including '#') */
  hash: string;
  /** True when viewing the directory's default README on default ref */
  isDefault: boolean;
}

export interface ExtensionHistoryState {
  ghReadmeExt?: {
    pathname: string;
    path: string;
    ref: string;
    explicitDefault?: boolean;
    autoSwitched?: boolean;
  };
  [key: string]: unknown;
}

/**
 * Reads the current URL (`?md=...&md_ref=...#hash`) and converts it to a validated RouteTarget.
 */
export function parseRouteFromUrl(url: URL, context: RepoContext): RouteTarget {
  const rawMd = url.searchParams.get(QUERY_PARAM_MD)?.trim() ?? '';
  const rawRef = url.searchParams.get(QUERY_PARAM_REF)?.trim() ?? '';
  const defaultRoute: RouteTarget = {
    path: context.defaultReadmePath,
    ref: context.ref,
    hash: url.hash,
    isDefault: true,
  };

  if (!rawMd) {
    return defaultRoute;
  }

  const normalized = normalizeRepoPath(rawMd);
  if (!normalized || !isMarkdownPath(normalized)) {
    return defaultRoute;
  }

  const targetRef = rawRef || context.ref;
  const isDefault = isDefaultTarget(normalized, targetRef, context);

  return {
    path: isDefault ? context.defaultReadmePath : normalized,
    ref: targetRef,
    hash: url.hash,
    isDefault,
  };
}

/**
 * Builds the next URL for an inline Markdown transition while preserving unrelated query parameters.
 */
export function buildUrlForRoute(currentUrl: URL, target: RouteTarget, context: RepoContext): URL {
  const next = new URL(currentUrl.toString());

  if (target.isDefault || isDefaultTarget(target.path, target.ref, context)) {
    next.searchParams.delete(QUERY_PARAM_MD);
    next.searchParams.delete(QUERY_PARAM_REF);
  } else {
    next.searchParams.set(QUERY_PARAM_MD, target.path);
    if (target.ref && target.ref !== context.ref) {
      next.searchParams.set(QUERY_PARAM_REF, target.ref);
    } else {
      next.searchParams.delete(QUERY_PARAM_REF);
    }
  }

  next.hash = target.hash || '';
  return next;
}

export type RouteChangeCallback = (target: RouteTarget) => void;

/**
 * Manages browser `history.pushState` / `replaceState` and `popstate` transitions
 * for inline Markdown navigation without colliding with GitHub's Turbo SPA router.
 */
export class InlineHistoryRouter {
  private readonly win: Window;
  private readonly context: RepoContext;
  private readonly activePathname: string;
  private hasInlineSession = false;
  private readonly onRouteChange: RouteChangeCallback;
  private readonly boundPopState: (event: PopStateEvent) => void;

  constructor(context: RepoContext, onRouteChange: RouteChangeCallback, win: Window = window) {
    this.win = win;
    this.context = context;
    this.activePathname = win.location.pathname;
    this.onRouteChange = onRouteChange;
    this.boundPopState = this.handlePopState.bind(this);
    // Capture phase so inline `?md=` back/forward transitions on the same repo pathname
    // don't trigger a full Turbo page reload.
    this.win.addEventListener('popstate', this.boundPopState, true);

    const initialUrl = new URL(this.win.location.href);
    if (initialUrl.searchParams.has(QUERY_PARAM_MD) || this.getExtensionState()?.ghReadmeExt) {
      this.hasInlineSession = true;
    }
  }

  getCurrentRoute(): RouteTarget {
    return parseRouteFromUrl(new URL(this.win.location.href), this.context);
  }

  hasUserExplicitlyChosenDefault(): boolean {
    const ext = this.getExtensionState()?.ghReadmeExt;
    return Boolean(ext && ext.pathname === this.win.location.pathname && ext.explicitDefault);
  }

  /**
   * Navigates to a target Markdown view and updates browser history.
   * Use `mode = 'replace'` for initial auto-switch so the browser Back button is never trapped.
   */
  navigate(
    target: RouteTarget,
    options: { mode?: 'push' | 'replace'; explicitDefault?: boolean; autoSwitched?: boolean } = {},
  ): void {
    const mode = options.mode ?? 'push';
    const currentUrl = new URL(this.win.location.href);
    const nextUrl = buildUrlForRoute(currentUrl, target, this.context);

    // Stamp the current baseline entry before our first pushState so pressing Back
    // returns to a state tagged with `ghReadmeExt` on this pathname.
    if (mode === 'push' && !this.hasInlineSession) {
      const baselineRoute = parseRouteFromUrl(currentUrl, this.context);
      const baselineState = this.mergeHistoryState({
        pathname: this.win.location.pathname,
        path: baselineRoute.path,
        ref: baselineRoute.ref,
      });
      this.win.history.replaceState(baselineState, '', currentUrl.toString());
    }

    this.hasInlineSession = true;

    const nextState = this.mergeHistoryState({
      pathname: this.win.location.pathname,
      path: target.path,
      ref: target.ref,
      explicitDefault: options.explicitDefault,
      autoSwitched: options.autoSwitched,
    });

    const relativeUrl = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
    if (mode === 'replace' || nextUrl.toString() === currentUrl.toString()) {
      this.win.history.replaceState(nextState, '', relativeUrl);
    } else {
      this.win.history.pushState(nextState, '', relativeUrl);
    }
  }

  /**
   * Clears `?md=` query parameter without pushing a new history entry (e.g. when user clicks
   * GitHub's native License / Security tab).
   */
  clearInlineQuerySilently(): void {
    const currentUrl = new URL(this.win.location.href);
    if (!currentUrl.searchParams.has(QUERY_PARAM_MD) && !currentUrl.searchParams.has(QUERY_PARAM_REF)) {
      return;
    }
    currentUrl.searchParams.delete(QUERY_PARAM_MD);
    currentUrl.searchParams.delete(QUERY_PARAM_REF);
    const nextState = this.mergeHistoryState({
      pathname: this.win.location.pathname,
      path: this.context.defaultReadmePath,
      ref: this.context.ref,
    });
    this.win.history.replaceState(
      nextState,
      '',
      `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`,
    );
  }

  destroy(): void {
    this.win.removeEventListener('popstate', this.boundPopState, true);
  }

  private getExtensionState(): ExtensionHistoryState | null {
    const raw = this.win.history.state;
    return raw && typeof raw === 'object' ? (raw as ExtensionHistoryState) : null;
  }

  private mergeHistoryState(
    extData: NonNullable<ExtensionHistoryState['ghReadmeExt']>,
  ): ExtensionHistoryState {
    const existing = this.getExtensionState() ?? {};
    return {
      ...existing,
      ghReadmeExt: extData,
    };
  }

  private handlePopState(event: PopStateEvent): void {
    // Only intercept popstate when staying on the exact same repository overview pathname
    if (this.win.location.pathname !== this.activePathname) {
      return;
    }

    const state = (event.state && typeof event.state === 'object'
      ? (event.state as ExtensionHistoryState)
      : null)?.ghReadmeExt;
    const currentUrl = new URL(this.win.location.href);
    const hasMdParam = currentUrl.searchParams.has(QUERY_PARAM_MD);

    if (!state && !hasMdParam && !this.hasInlineSession) {
      return;
    }

    // Prevent GitHub's Turbo / React Router popstate handler from triggering a full page reload
    // for same-page inline `?md=` back/forward navigation.
    event.stopImmediatePropagation();

    const route = parseRouteFromUrl(currentUrl, this.context);
    this.onRouteChange(route);
  }
}
