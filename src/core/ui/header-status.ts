import { locateRightStatusMount, type ReadmeOverviewDom } from '../github/overview-dom.js';
import { buildBlobUrl, buildEditUrl, type RepoContext } from '../resolver.js';
import { EXTERNAL_ICON_SVG, parseSvg } from './icons.js';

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

/**
 * Mounts the right-side header status bar inside a zero-flex-width anchor so showing it
 * never shrinks Primer's `<nav data-hide-icons-breakpoint="medium">` below 768px,
 * and keeps GitHub's native Edit link synchronized with the active Markdown file.
 */
export function mountHeaderStatus(
  doc: Document,
  dom: ReadmeOverviewDom,
  signal: AbortSignal,
): HeaderStatusController {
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
      pathBadge.hidden = false;
      openBlobBtn.href = blobHref;
      openBlobBtn.hidden = false;
      ensureMounted();
      rightStatusAnchor.hidden = false;
      syncEditLinkHref(context, path, ref);
    },

    showDefault(context) {
      currentActivePath = '';
      currentCompactLabel = '';
      pathBadge.textContent = '';
      pathBadge.hidden = true;
      openBlobBtn.hidden = true;
      rightStatusAnchor.hidden = spinnerEl.hidden;
      syncEditLinkHref(context, context.defaultReadmePath, context.ref);
    },

    hideForNonReadmeTab() {
      spinnerEl.hidden = true;
      currentActivePath = '';
      rightStatusAnchor.hidden = true;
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
      } else if (!currentActivePath) {
        rightStatusAnchor.hidden = true;
      }
    },

    hideSpinner() {
      spinnerEl.hidden = true;
    },

    resync(context, path, ref) {
      ensureMounted();
      syncEditLinkHref(context, path, ref);
    },

    destroy() {
      if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
      currentSlotHost?.removeAttribute('data-gh-readme-ext-slot-host');
      restoreDefaultEditLinkHref();
      rightStatusAnchor.remove();
    },
  };
}
