import { locateRightStatusMount, type ReadmeOverviewDom } from '../github/overview-dom.js';
import { buildBlobUrl, buildEditUrl, type RepoContext } from '../resolver.js';
import { EXTERNAL_ICON_SVG, parseSvg } from './icons.js';

export interface HeaderStatusOptions {
  showCopyPathButton?: boolean;
  showOpenFileButton?: boolean;
}

export interface HeaderStatusController {
  showFile(context: RepoContext, path: string, ref: string): void;
  showDefault(context: RepoContext): void;
  hideForNonReadmeTab(): void;
  setLoading(loading: boolean): void;
  hideSpinner(): void;
  resync(context: RepoContext, path: string, ref: string): void;
  destroy(): void;
}

function formatCompactDisplayPath(path: string, currentDir: string): string {
  let display = path;
  if (currentDir && display.toLowerCase().startsWith(`${currentDir.toLowerCase()}/`)) {
    display = display.slice(currentDir.length + 1);
  }
  if (display.length <= 36) {
    return display;
  }
  const parts = display.split('/');
  if (parts.length >= 3) {
    return `…/${parts.slice(-2).join('/')}`;
  }
  return `…${display.slice(-33)}`;
}

const OVERLAY_SAFETY_GAP_PX = 12;
const OVERLAY_ICON_AND_GAP_PX = 44; // open button (32px) + gap/margin
const OVERLAY_MIN_PATH_WIDTH_PX = 76;
const OVERLAY_DEFAULT_MAX_PATH_PX = 240;
const INLINE_RECOVER_HYSTERESIS_PX = 16;

/**
 * Mounts the right-side header status bar inside `readmeHeaderSlot` (or the right actions
 * wrapper). Uses a 0-width overlay anchor when there is enough horizontal space so Primer's
 * `<nav>` never shrinks or hides tab icons, shrinks the path pill first when space is tight,
 * and falls back to inline (in-flow) layout only when it would otherwise overlap tabs or "More".
 */
export function mountHeaderStatus(
  doc: Document,
  dom: ReadmeOverviewDom,
  signal: AbortSignal,
  options?: HeaderStatusOptions,
): HeaderStatusController {
  const showCopyPathButton = options?.showCopyPathButton ?? true;
  const showOpenFileButton = options?.showOpenFileButton ?? true;
  const hasVisibleControls = showCopyPathButton || showOpenFileButton;
  const win = doc.defaultView ?? window;

  const rightStatusAnchor = doc.createElement('div');
  rightStatusAnchor.className = 'gh-readme-ext-header-status-anchor';
  rightStatusAnchor.setAttribute('data-gh-readme-ext-ui', 'header-status');
  rightStatusAnchor.hidden = true;

  const rightStatusGroup = doc.createElement('div');
  rightStatusGroup.className = 'gh-readme-ext-header-status';

  const spinnerEl = doc.createElement('span');
  spinnerEl.className = 'gh-readme-ext-spinner';
  spinnerEl.setAttribute('aria-hidden', 'true');
  spinnerEl.hidden = true;

  const pathBadge = doc.createElement('button');
  pathBadge.type = 'button';
  pathBadge.className = 'gh-readme-ext-path-link';
  pathBadge.title = 'Click to copy file path';

  let currentActivePath = '';
  let copyFeedbackTimer: ReturnType<typeof setTimeout> | null = null;
  let currentCompactLabel = '';

  pathBadge.addEventListener(
    'click',
    (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!currentActivePath) return;
      void navigator.clipboard?.writeText?.(currentActivePath);
      pathBadge.textContent = 'Copied!';
      pathBadge.setAttribute('data-copied', 'true');
      if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
      copyFeedbackTimer = setTimeout(() => {
        pathBadge.removeAttribute('data-copied');
        pathBadge.textContent = currentCompactLabel;
      }, 1200);
    },
    { signal },
  );

  const openBlobBtn = doc.createElement('a');
  openBlobBtn.className = 'gh-readme-ext-icon-btn';
  openBlobBtn.setAttribute('aria-label', 'Open file page');
  openBlobBtn.title = 'Open file page';
  openBlobBtn.appendChild(parseSvg(doc, EXTERNAL_ICON_SVG));

  rightStatusGroup.appendChild(spinnerEl);
  rightStatusGroup.appendChild(pathBadge);
  rightStatusGroup.appendChild(openBlobBtn);
  rightStatusAnchor.appendChild(rightStatusGroup);

  let currentSlotHost: HTMLElement | null = null;
  let isInlineFallback = false;
  let inlineEnteredHeaderWidth = 0;
  let layoutRafId: number | null = null;

  const setOverlayMode = (maxPathWidthPx: number | null): void => {
    isInlineFallback = false;
    inlineEnteredHeaderWidth = 0;
    rightStatusAnchor.removeAttribute('data-gh-readme-ext-layout');
    if (maxPathWidthPx !== null) {
      rightStatusAnchor.style.setProperty('--gh-readme-ext-path-max-width', `${Math.floor(maxPathWidthPx)}px`);
    } else {
      rightStatusAnchor.style.removeProperty('--gh-readme-ext-path-max-width');
    }
  };

  const setInlineMode = (headerWidth: number): void => {
    isInlineFallback = true;
    inlineEnteredHeaderWidth = headerWidth;
    rightStatusAnchor.setAttribute('data-gh-readme-ext-layout', 'inline');
    rightStatusAnchor.style.removeProperty('--gh-readme-ext-path-max-width');
  };

  const measureLeftNavRightEdge = (): number | null => {
    const navRoot =
      dom.nativeTabList?.closest('nav') ??
      dom.nativeTabList ??
      dom.headerBar.querySelector<HTMLElement>('.gh-readme-ext-subdir-tablist');
    if (!navRoot) return null;

    let maxRight = 0;
    const items = navRoot.querySelectorAll<HTMLElement>('li, button, a');
    for (const el of items) {
      if (el.closest('[data-gh-readme-ext-ui="header-status"]')) continue;
      if (el.hidden) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (rect.right > maxRight) {
        maxRight = rect.right;
      }
    }
    return maxRight > 0 ? maxRight : null;
  };

  const evaluateLayout = (forceRecheck = false): void => {
    if (rightStatusAnchor.hidden || !rightStatusAnchor.isConnected) {
      return;
    }

    const headerRect = dom.headerBar.getBoundingClientRect();
    // Skip in non-layout environments (e.g. jsdom)
    if (headerRect.width <= 0) {
      return;
    }

    // Below 768px CSS handles inline layout directly
    const viewportWidth = doc.documentElement.clientWidth || win.innerWidth || 0;
    if (viewportWidth > 0 && viewportWidth < 768) {
      setOverlayMode(null);
      return;
    }

    // Hysteresis: while in inline fallback, avoid oscillating back to overlay until
    // the header has grown noticeably wider (or content/file changed via forceRecheck).
    if (isInlineFallback) {
      if (!forceRecheck && headerRect.width <= inlineEnteredHeaderWidth + INLINE_RECOVER_HYSTERESIS_PX) {
        return;
      }
      // Temporarily restore overlay mode to measure true un-shrunk nav width
      setOverlayMode(null);
    } else {
      // Clear any previous dynamic shrink before measuring natural width
      rightStatusAnchor.style.removeProperty('--gh-readme-ext-path-max-width');
    }

    const leftNavRight = measureLeftNavRightEdge();
    if (leftNavRight === null) {
      return;
    }

    const anchorRect = rightStatusAnchor.getBoundingClientRect();
    const availableSpace = anchorRect.left - leftNavRight - OVERLAY_SAFETY_GAP_PX;
    const naturalStatusWidth = rightStatusGroup.getBoundingClientRect().width;

    if (naturalStatusWidth <= 0) {
      return;
    }

    if (availableSpace >= naturalStatusWidth) {
      // Plenty of space: keep 0-width overlay with full path width (tab icons stay intact)
      setOverlayMode(null);
      return;
    }

    // Try shrinking only the path badge while staying in 0-width overlay mode
    const extraNonPathWidth =
      (spinnerEl.hidden ? 0 : 20) + (openBlobBtn.hidden ? 0 : OVERLAY_ICON_AND_GAP_PX);
    const allowablePathWidth = availableSpace - extraNonPathWidth;
    if (!pathBadge.hidden && allowablePathWidth >= OVERLAY_MIN_PATH_WIDTH_PX) {
      setOverlayMode(Math.min(OVERLAY_DEFAULT_MAX_PATH_PX, allowablePathWidth));
      return;
    }

    // Not enough space even when shrunk: fall back to inline flow so Primer avoids overlap
    setInlineMode(headerRect.width);
  };

  const scheduleEvaluateLayout = (forceRecheck = false): void => {
    if (layoutRafId !== null && typeof win.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(layoutRafId);
      layoutRafId = null;
    }
    if (typeof win.requestAnimationFrame === 'function') {
      layoutRafId = win.requestAnimationFrame(() => {
        layoutRafId = null;
        evaluateLayout(forceRecheck);
      });
    } else {
      evaluateLayout(forceRecheck);
    }
  };

  const ensureMounted = (): void => {
    if (rightStatusAnchor.isConnected && dom.headerBar.contains(rightStatusAnchor)) {
      return;
    }
    if (currentSlotHost) {
      currentSlotHost.removeAttribute('data-gh-readme-ext-slot-host');
      currentSlotHost = null;
    }
    const target = locateRightStatusMount(dom.headerBar, dom.nativeTabList);
    if (target.isHeaderSlot) {
      target.container.setAttribute('data-gh-readme-ext-slot-host', 'true');
      currentSlotHost = target.container;
    }
    if (target.beforeEl && target.container.contains(target.beforeEl)) {
      target.container.insertBefore(rightStatusAnchor, target.beforeEl);
    } else {
      target.container.appendChild(rightStatusAnchor);
    }
  };

  ensureMounted();

  let resizeObserver: ResizeObserver | null = null;
  if (typeof win.ResizeObserver === 'function') {
    resizeObserver = new win.ResizeObserver(() => {
      scheduleEvaluateLayout(false);
    });
    resizeObserver.observe(dom.headerBar);
    const navRoot = dom.nativeTabList?.closest('nav') ?? dom.nativeTabList;
    if (navRoot && navRoot !== dom.headerBar) {
      resizeObserver.observe(navRoot);
    }
  }
  win.addEventListener('resize', () => scheduleEvaluateLayout(false), { passive: true, signal });

  const findEditAnchor = (): HTMLAnchorElement | null =>
    dom.headerBar.querySelector<HTMLAnchorElement>('a[href*="/edit/"]');

  const initialEditHref = findEditAnchor()?.getAttribute('href') ?? null;

  const syncEditLinkHref = (context: RepoContext, filePath: string, ref: string): void => {
    const liveEditAnchor = findEditAnchor();
    if (liveEditAnchor) {
      liveEditAnchor.setAttribute('href', buildEditUrl(context.owner, context.repo, ref, filePath));
    }
  };

  const restoreDefaultEditLinkHref = (): void => {
    if (!initialEditHref) return;
    const liveEditAnchor = findEditAnchor();
    if (liveEditAnchor) {
      liveEditAnchor.setAttribute('href', initialEditHref);
    }
  };

  return {
    showFile(context, path, ref) {
      const blobHref = buildBlobUrl(context.owner, context.repo, ref, path);
      currentActivePath = path;
      currentCompactLabel = formatCompactDisplayPath(path, context.currentDir);
      if (copyFeedbackTimer) {
        clearTimeout(copyFeedbackTimer);
        copyFeedbackTimer = null;
      }
      pathBadge.removeAttribute('data-copied');
      pathBadge.textContent = currentCompactLabel;
      pathBadge.title = `${path} — Click to copy path`;
      pathBadge.hidden = !showCopyPathButton;
      openBlobBtn.href = blobHref;
      openBlobBtn.hidden = !showOpenFileButton;
      ensureMounted();
      rightStatusAnchor.hidden = !hasVisibleControls && spinnerEl.hidden;
      syncEditLinkHref(context, path, ref);
      if (!rightStatusAnchor.hidden) {
        scheduleEvaluateLayout(true);
      } else {
        setOverlayMode(null);
      }
    },

    showDefault(context) {
      currentActivePath = '';
      currentCompactLabel = '';
      pathBadge.textContent = '';
      pathBadge.hidden = true;
      openBlobBtn.hidden = true;
      rightStatusAnchor.hidden = spinnerEl.hidden;
      setOverlayMode(null);
      syncEditLinkHref(context, context.defaultReadmePath, context.ref);
    },

    hideForNonReadmeTab() {
      spinnerEl.hidden = true;
      currentActivePath = '';
      rightStatusAnchor.hidden = true;
      setOverlayMode(null);
      restoreDefaultEditLinkHref();
    },

    setLoading(loading) {
      spinnerEl.hidden = !loading;
      if (loading) {
        if (!currentActivePath) {
          pathBadge.hidden = true;
          openBlobBtn.hidden = true;
        }
        rightStatusAnchor.hidden = false;
        scheduleEvaluateLayout(false);
      } else if (!currentActivePath || !hasVisibleControls) {
        rightStatusAnchor.hidden = true;
        setOverlayMode(null);
      }
    },

    hideSpinner() {
      spinnerEl.hidden = true;
      if (!currentActivePath || !hasVisibleControls) {
        rightStatusAnchor.hidden = true;
        setOverlayMode(null);
        return;
      }
      scheduleEvaluateLayout(false);
    },

    resync(context, path, ref) {
      ensureMounted();
      syncEditLinkHref(context, path, ref);
      scheduleEvaluateLayout(true);
    },

    destroy() {
      if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
      if (layoutRafId !== null && typeof win.cancelAnimationFrame === 'function') {
        win.cancelAnimationFrame(layoutRafId);
      }
      resizeObserver?.disconnect();
      currentSlotHost?.removeAttribute('data-gh-readme-ext-slot-host');
      restoreDefaultEditLinkHref();
      rightStatusAnchor.remove();
    },
  };
}
