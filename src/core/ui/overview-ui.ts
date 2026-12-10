import type { LocalizedReadmeEntry } from '../detector.js';
import type { ReadmeOverviewDom } from '../github/overview-dom.js';
import { mountCustomOutlinePopover } from '../outline.js';
import type { RepoContext } from '../resolver.js';
import { type HeaderStatusOptions, mountHeaderStatus } from './header-status.js';
import { mountLanguageTabs } from './language-tabs.js';

export interface UIHandlers {
  onSelectDefaultReadme: () => void;
  onSelectLocalizedReadme: (entry: LocalizedReadmeEntry) => void;
  onNavigateHash?: (hash: string) => void;
}

export interface InjectedOverviewUI {
  setActiveFile(params: {
    context: RepoContext;
    path: string;
    ref: string;
    isDefault: boolean;
  }): void;
  setLoading(loading: boolean): void;
  renderCustomMarkdown(articleEl: HTMLElement): void;
  showDefaultMarkdown(): void;
  hideCustomViewerForNativeNonReadmeTab(): void;
  getActiveViewerElement(): HTMLElement;
  isConnected(): boolean;
  destroy(): void;
}

/**
 * Injects Primer-compliant localized README tabs (cloning native Primer UnderlineNav item classes
 * when present so bar height, icons, underline, and sibling License/Security tabs remain 100% intact),
 * overflow language dropdown, right-side header controls, and a non-destructive sibling Markdown viewer.
 */
export function mountOverviewUI(
  doc: Document,
  dom: ReadmeOverviewDom,
  directTabs: readonly LocalizedReadmeEntry[],
  overflowTabs: readonly LocalizedReadmeEntry[],
  handlers: UIHandlers,
  headerStatusOptions?: HeaderStatusOptions,
): InjectedOverviewUI {
  for (const stale of dom.overviewRoot.querySelectorAll('[data-gh-readme-ext-ui]')) {
    stale.remove();
  }

  dom.headerBar.setAttribute('data-gh-readme-ext-header', 'true');

  const abortController = new AbortController();
  const { signal } = abortController;

  // 1. Mount language tabs & overflow dropdown
  const languageTabs = mountLanguageTabs(doc, dom, directTabs, overflowTabs, handlers, signal);

  // 2. Mount right-side header status bar & Edit link synchronization
  const headerStatus = mountHeaderStatus(doc, dom, signal, headerStatusOptions);

  // 3. Create non-destructive sibling custom viewer as a direct child of `overviewRoot`
  //    inheriting `nativeBodyContainer`'s Primer padding/box classes (`Box_2__...` / `Box-body`)
  const customViewer = doc.createElement('div');
  const inheritedBodyClass =
    dom.nativeBodyContainer !== dom.nativeMarkdownArticle ? dom.nativeBodyContainer.className : '';
  customViewer.className = [inheritedBodyClass, 'gh-readme-ext-viewer'].filter(Boolean).join(' ');
  customViewer.setAttribute('data-gh-readme-ext-viewer', 'true');
  customViewer.setAttribute('data-gh-readme-ext-ui', 'viewer');
  customViewer.hidden = true;

  dom.overviewRoot.insertBefore(customViewer, dom.nativeBodyContainer.nextSibling);

  let showingCustom = false;
  let postRenderSyncTimer: ReturnType<typeof setTimeout> | null = null;

  const outlinePopover = mountCustomOutlinePopover({
    doc,
    win: doc.defaultView ?? window,
    headerBar: dom.headerBar,
    isCustomModeActive: () => showingCustom,
    getCustomViewer: () => customViewer,
    onNavigateHash: (hash) => {
      handlers.onNavigateHash?.(hash);
    },
  });

  const resetViewState = (): void => {
    customViewer.removeAttribute('data-gh-readme-ext-loading');
    dom.overviewRoot.removeAttribute('data-gh-readme-ext-mode');
    dom.nativeMarkdownArticle.removeAttribute('data-gh-readme-ext-native-hidden');
    dom.nativeBodyContainer.removeAttribute('data-gh-readme-ext-loading');
  };

  return {
    setActiveFile({ context, path, ref, isDefault }) {
      outlinePopover.close();
      if (postRenderSyncTimer) {
        clearTimeout(postRenderSyncTimer);
        postRenderSyncTimer = null;
      }

      languageTabs.syncSelection({ path, ref, isDefault });

      if (isDefault) {
        headerStatus.showDefault(context);
      } else {
        headerStatus.showFile(context, path, ref);

        // When switching directly from native `License` -> `README (JA)`, React re-renders
        // `headerBar` asynchronously after `readmeTab.click()` to re-mount `Outline`, `Edit`,
        // and `readmeHeaderSlot`. Re-verify attachment once React commits!
        postRenderSyncTimer = setTimeout(() => {
          postRenderSyncTimer = null;
          if (!showingCustom) return;
          headerStatus.resync(context, path, ref);
          languageTabs.setNativeTabsSuppressed(true);
        }, 0);
      }
    },

    setLoading(loading: boolean) {
      headerStatus.setLoading(loading);
      const targetView = showingCustom ? customViewer : dom.nativeBodyContainer;
      targetView.toggleAttribute('data-gh-readme-ext-loading', loading);
    },

    renderCustomMarkdown(articleEl: HTMLElement) {
      showingCustom = true;
      headerStatus.hideSpinner();
      customViewer.replaceChildren(articleEl);
      customViewer.hidden = false;
      customViewer.removeAttribute('data-gh-readme-ext-loading');
      dom.overviewRoot.setAttribute('data-gh-readme-ext-mode', 'custom');
      dom.nativeMarkdownArticle.setAttribute('data-gh-readme-ext-native-hidden', 'true');
      dom.nativeBodyContainer.removeAttribute('data-gh-readme-ext-loading');
    },

    showDefaultMarkdown() {
      outlinePopover.close();
      showingCustom = false;
      headerStatus.hideSpinner();
      customViewer.hidden = true;
      customViewer.replaceChildren();
      resetViewState();
    },

    hideCustomViewerForNativeNonReadmeTab() {
      outlinePopover.close();
      showingCustom = false;
      customViewer.hidden = true;
      resetViewState();
      languageTabs.syncSelection(null);
      headerStatus.hideForNonReadmeTab();
    },

    getActiveViewerElement() {
      return showingCustom ? customViewer : dom.nativeBodyContainer;
    },

    isConnected() {
      return customViewer.isConnected && dom.headerBar.isConnected;
    },

    destroy() {
      if (postRenderSyncTimer) clearTimeout(postRenderSyncTimer);
      outlinePopover.destroy();
      abortController.abort();
      resetViewState();
      dom.headerBar.removeAttribute('data-gh-readme-ext-header');
      languageTabs.destroy();
      headerStatus.destroy();
      customViewer.remove();
    },
  };
}
