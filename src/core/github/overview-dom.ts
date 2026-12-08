export interface ReadmeOverviewDom {
  overviewRoot: HTMLElement;
  headerBar: HTMLElement;
  /** Direct child of `overviewRoot` wrapping the rendered README body (`Box_2__...` / `.Box-body`) */
  nativeBodyContainer: HTMLElement;
  /** Existing Primer UnderlineNav `<ul>` (`role="list"` or `role="tablist"`) if present */
  nativeTabList: HTMLElement | null;
  /** Native default README tab interactive element (`<a>` or `<button>`) if `nativeTabList` exists */
  nativeReadmeTab: HTMLElement | null;
  /** Right-side action container inside `headerBar`, or `headerBar` itself when buttons are direct children */
  rightActionsContainer: HTMLElement;
  /** Native React/SSR `.markdown-body` article element */
  nativeMarkdownArticle: HTMLElement;
}

function isExcludedMarkdownBody(el: HTMLElement): boolean {
  if (el.hasAttribute('data-gh-readme-ext-rendered')) return true;
  if (el.closest('[data-gh-readme-ext-viewer]')) return true;
  if (el.closest('.commit-desc, .js-comment-body, .release-body, [data-testid="commit-row-description"]')) {
    return true;
  }
  return false;
}

export function locateRightStatusMount(
  headerBar: HTMLElement,
  nativeTabList: HTMLElement | null,
): { container: HTMLElement; beforeEl: HTMLElement | null; isHeaderSlot: boolean } {
  const headerSlot = Array.from(
    headerBar.querySelectorAll<HTMLElement>('[class*="readmeHeaderSlot"], [class*="HeaderSlot"]'),
  ).find((el) => !nativeTabList || !nativeTabList.contains(el));

  if (headerSlot) {
    const firstChild =
      Array.from(headerSlot.children).find(
        (ch): ch is HTMLElement =>
          ch instanceof HTMLElement && !ch.hasAttribute('data-gh-readme-ext-ui'),
      ) ?? null;
    return { container: headerSlot, beforeEl: firstChild, isHeaderSlot: true };
  }

  const navRoot = nativeTabList?.closest('nav') ?? nativeTabList;
  const firstRightControl = Array.from(
    headerBar.querySelectorAll<HTMLElement>('button, a[href]'),
  ).find(
    (el) =>
      (!navRoot || !navRoot.contains(el)) &&
      !el.closest('[data-gh-readme-ext-ui]'),
  );

  if (firstRightControl) {
    const parent = firstRightControl.parentElement;
    if (
      parent &&
      parent !== headerBar &&
      headerBar.contains(parent) &&
      (!navRoot || !parent.contains(navRoot))
    ) {
      const firstChild =
        Array.from(parent.children).find(
          (ch): ch is HTMLElement =>
            ch instanceof HTMLElement && !ch.hasAttribute('data-gh-readme-ext-ui'),
        ) ?? firstRightControl;
      return { container: parent, beforeEl: firstChild, isHeaderSlot: false };
    }
    return { container: headerBar, beforeEl: firstRightControl, isHeaderSlot: false };
  }

  return { container: headerBar, beforeEl: null, isHeaderSlot: false };
}

function findUnderlineNavList(container: HTMLElement, excludeSubtree: HTMLElement): HTMLElement | null {
  const candidates = container.querySelectorAll<HTMLElement>(
    '[role="tablist"], nav[aria-label*="Repository files" i] ul, nav[class*="Underline"] ul, [class*="UnderlineNav"] ul',
  );
  for (const el of candidates) {
    if (!excludeSubtree.contains(el)) {
      return el;
    }
  }
  return null;
}

export function findReadmeOverviewDom(doc: Document): ReadmeOverviewDom | null {
  const candidates = [
    ...Array.from(doc.querySelectorAll<HTMLElement>('[data-testid="readme"] article.markdown-body')),
    ...Array.from(doc.querySelectorAll<HTMLElement>('#readme article.markdown-body')),
    ...Array.from(doc.querySelectorAll<HTMLElement>('article.markdown-body.entry-content')),
    ...Array.from(doc.querySelectorAll<HTMLElement>('main article.markdown-body')),
  ];

  const nativeMarkdownArticle = candidates.find((el) => !isExcludedMarkdownBody(el)) ?? null;
  if (!nativeMarkdownArticle) return null;

  let current: HTMLElement | null = nativeMarkdownArticle.parentElement;
  let overviewRoot: HTMLElement | null = null;
  let headerBar: HTMLElement | null = null;
  let nativeTabList: HTMLElement | null = null;

  for (let depth = 0; depth < 9 && current && current.tagName !== 'MAIN' && current.tagName !== 'BODY'; depth++) {
    const tabList = findUnderlineNavList(current, nativeMarkdownArticle);
    if (tabList) {
      overviewRoot = current;
      nativeTabList = tabList;
      let headerCandidate: HTMLElement | null = tabList;
      while (
        headerCandidate.parentElement &&
        headerCandidate.parentElement !== current &&
        !headerCandidate.parentElement.contains(nativeMarkdownArticle)
      ) {
        headerCandidate = headerCandidate.parentElement;
      }
      headerBar = headerCandidate;
      break;
    }

    // Fallback for subdirectory `/tree/...` README card or classic `.Box` without UnderlineNav
    const boxHeader =
      current.querySelector<HTMLElement>(':scope > .Box-header') ??
      Array.from(current.children).find(
        (child): child is HTMLElement =>
          child instanceof HTMLElement &&
          !child.contains(nativeMarkdownArticle) &&
          !child.querySelector('nav[aria-label*="Repository files" i]') &&
          (/^\s*readme(?:\.[a-z]+)?\s*$/i.test(child.textContent ?? '') ||
            Boolean(child.querySelector('a[href*="/edit/"], svg.octicon-book, svg.octicon-pencil'))),
      ) ??
      null;

    if (boxHeader) {
      overviewRoot = current;
      headerBar = boxHeader;
      break;
    }

    current = current.parentElement;
  }

  if (!overviewRoot || !headerBar) {
    return null;
  }

  // Locate direct child of overviewRoot holding nativeMarkdownArticle (e.g. `Box_2__...` or `.Box-body`)
  let nativeBodyContainer: HTMLElement = nativeMarkdownArticle;
  while (
    nativeBodyContainer.parentElement &&
    nativeBodyContainer.parentElement !== overviewRoot
  ) {
    nativeBodyContainer = nativeBodyContainer.parentElement;
  }

  // Locate native README tab inside nativeTabList
  let nativeReadmeTab: HTMLElement | null = null;
  if (nativeTabList) {
    const tabs = Array.from(
      nativeTabList.querySelectorAll<HTMLElement>('[role="tab"], a, button'),
    ).filter((el) => !el.closest('[data-gh-readme-ext-ui]'));

    nativeReadmeTab =
      tabs.find((el) => {
        const action = el.getAttribute('data-telemetry-action') ?? '';
        if (action.includes('view_readme')) return true;
        return /^\s*readme(?:\.[a-z]+)?\s*$/i.test(el.textContent ?? '');
      }) ??
      tabs[0] ??
      null;
  }

  const rightMount = locateRightStatusMount(headerBar, nativeTabList);
  const rightActionsContainer = rightMount.container;

  return {
    overviewRoot,
    headerBar,
    nativeBodyContainer,
    nativeTabList,
    nativeReadmeTab,
    rightActionsContainer,
    nativeMarkdownArticle,
  };
}
