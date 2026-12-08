import type { ReadmeOverviewDom } from './github/overview-dom.js';

export interface NativeTabCoexistenceCallbacks {
  onSelectNativeReadmeTab: () => void;
  onSelectNativeNonReadmeTab: () => void;
}

export interface NativeTabCoexistenceController {
  ensureNativeReadmePanelSelected: () => void;
}

/**
 * Coordinates clicks on GitHub's native overview tabs (README / License / Security)
 * and provides programmatic re-selection of the native README tab without re-entering
 * the user-click handler.
 */
export function bindNativeTabCoexistence(
  dom: ReadmeOverviewDom,
  signal: AbortSignal,
  callbacks: NativeTabCoexistenceCallbacks,
): NativeTabCoexistenceController {
  let isProgrammaticNativeTabClick = false;

  if (dom.nativeTabList) {
    dom.nativeTabList.addEventListener(
      'click',
      (event) => {
        if (isProgrammaticNativeTabClick) return;
        const target = event.target as HTMLElement | null;
        if (!target || target.closest('[data-gh-readme-ext-ui]')) return;

        const clickedTab = target.closest<HTMLElement>('[role="tab"], a, button');
        if (!clickedTab || !dom.nativeTabList?.contains(clickedTab)) return;

        if (
          dom.nativeReadmeTab &&
          (clickedTab === dom.nativeReadmeTab || dom.nativeReadmeTab.contains(clickedTab))
        ) {
          callbacks.onSelectNativeReadmeTab();
        } else {
          callbacks.onSelectNativeNonReadmeTab();
        }
      },
      { signal },
    );
  }

  const ensureNativeReadmePanelSelected = (): void => {
    const readmeTab = dom.nativeReadmeTab;
    if (!readmeTab) return;

    const isSelected =
      readmeTab.getAttribute('aria-selected') === 'true' ||
      readmeTab.getAttribute('aria-current') === 'page' ||
      readmeTab.classList.contains('selected');

    if (!isSelected) {
      isProgrammaticNativeTabClick = true;
      try {
        readmeTab.click();
      } finally {
        isProgrammaticNativeTabClick = false;
      }
    }
  };

  return { ensureNativeReadmePanelSelected };
}
