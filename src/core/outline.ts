import { FILTER_ICON_SVG, parseSvg } from './ui/icons.js';

export interface MarkdownHeadingItem {
  text: string;
  level: number;
  depth: number;
  hash: string;
  targetEl: HTMLElement;
}

/**
 * Extracts clean heading items (`h1`..`h6`) and their target anchor hashes
 * from a rendered GitHub Markdown container.
 */
export function extractMarkdownHeadings(root: ParentNode): MarkdownHeadingItem[] {
  const headingNodes = Array.from(root.querySelectorAll<HTMLHeadingElement>('h1, h2, h3, h4, h5, h6'));
  const rawItems: Array<Omit<MarkdownHeadingItem, 'depth'>> = [];

  for (const h of headingNodes) {
    const level = Number(h.tagName.slice(1));
    if (!Number.isFinite(level) || level < 1 || level > 6) continue;

    // Strip anchor permalink icons / hidden elements when reading display text
    const clone = h.cloneNode(true) as HTMLElement;
    for (const noise of clone.querySelectorAll('.anchor, svg, [aria-hidden="true"]')) {
      noise.remove();
    }
    const text = clone.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    if (!text) continue;

    const wrapper = h.parentElement?.classList.contains('markdown-heading') ? h.parentElement : null;
    const anchor =
      (wrapper ?? h).querySelector<HTMLAnchorElement>('a.anchor[href^="#"], a[id^="user-content-"][href^="#"]') ??
      (wrapper ?? h).querySelector<HTMLAnchorElement>('a[href^="#"]');

    let hash = anchor?.getAttribute('href') ?? '';
    if (!hash) {
      const idSource = h.id || anchor?.id || '';
      if (idSource) {
        hash = `#${encodeURIComponent(idSource.replace(/^user-content-/, ''))}`;
      }
    }

    rawItems.push({
      text,
      level,
      hash,
      targetEl: wrapper ?? h,
    });
  }

  if (rawItems.length === 0) return [];

  const minLevel = Math.min(...rawItems.map((item) => item.level));
  return rawItems.map((item) => ({
    ...item,
    depth: Math.min(4, Math.max(0, item.level - minLevel)),
  }));
}

function findCurrentActiveHeadingIndex(items: readonly MarkdownHeadingItem[]): number {
  if (items.length === 0) return -1;
  let activeIdx = 0;
  for (let i = 0; i < items.length; i++) {
    const rect = items[i]!.targetEl.getBoundingClientRect();
    if (rect.top <= 128) {
      activeIdx = i;
    } else {
      break;
    }
  }
  return activeIdx;
}

export interface OutlinePopoverController {
  close(): void;
  destroy(): void;
}

export interface OutlinePopoverOptions {
  doc: Document;
  win: Window;
  headerBar: HTMLElement;
  isCustomModeActive: () => boolean;
  getCustomViewer: () => HTMLElement;
  onNavigateHash: (hash: string) => void;
}

const OUTLINE_BTN_SELECTOR =
  'button[aria-label="Outline" i], button[aria-label*="Table of contents" i], button[data-telemetry-action*="outline" i]';

/**
 * Intercepts GitHub's native `Outline (≡)` button while an extension-rendered Markdown file
 * (`README (JA)` or inline `.md`) is displayed, rendering a Primer-compliant filterable TOC popover.
 */
export function mountCustomOutlinePopover(options: OutlinePopoverOptions): OutlinePopoverController {
  const { doc, win, headerBar, isCustomModeActive, getCustomViewer, onNavigateHash } = options;
  const abortController = new AbortController();
  const { signal } = abortController;

  let popoverEl: HTMLDivElement | null = null;
  let currentTriggerBtn: HTMLElement | null = null;

  const close = (): void => {
    if (popoverEl) {
      popoverEl.remove();
      popoverEl = null;
    }
    if (currentTriggerBtn) {
      currentTriggerBtn.setAttribute('aria-expanded', 'false');
      currentTriggerBtn = null;
    }
  };

  const openForButton = (triggerBtn: HTMLElement): void => {
    close();

    const viewer = getCustomViewer();
    const allHeadings = extractMarkdownHeadings(viewer);
    const activeHeading = allHeadings[findCurrentActiveHeadingIndex(allHeadings)] ?? null;

    currentTriggerBtn = triggerBtn;
    triggerBtn.setAttribute('aria-expanded', 'true');

    const pop = doc.createElement('div');
    pop.className = 'gh-readme-ext-outline-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Outline');
    pop.setAttribute('data-gh-readme-ext-ui', 'outline-popover');

    // Position right-aligned below triggerBtn
    const rect = triggerBtn.getBoundingClientRect();
    const docWidth = doc.documentElement.clientWidth || win.innerWidth || 1024;
    const topPx = Math.max(8, rect.bottom + win.scrollY + 6);
    const rightPx = Math.max(8, docWidth - rect.right - win.scrollX);
    pop.style.top = `${topPx}px`;
    pop.style.right = `${rightPx}px`;

    // Filter input header
    const searchWrap = doc.createElement('div');
    searchWrap.className = 'gh-readme-ext-outline-search-wrap';

    const inputBox = doc.createElement('div');
    inputBox.className = 'gh-readme-ext-outline-input-box';
    inputBox.appendChild(parseSvg(doc, FILTER_ICON_SVG));

    const filterInput = doc.createElement('input');
    filterInput.type = 'text';
    filterInput.className = 'gh-readme-ext-outline-input';
    filterInput.placeholder = 'Filter headings';
    filterInput.setAttribute('aria-label', 'Filter headings');
    filterInput.autocomplete = 'off';
    filterInput.spellcheck = false;
    inputBox.appendChild(filterInput);
    searchWrap.appendChild(inputBox);

    // Heading items list
    const listEl = doc.createElement('ul');
    listEl.className = 'gh-readme-ext-outline-list';
    listEl.setAttribute('role', 'list');

    let visibleButtons: HTMLButtonElement[] = [];
    let focusedIndex = -1;

    const updateKeyboardFocus = (nextIdx: number): void => {
      for (const [i, btn] of visibleButtons.entries()) {
        btn.toggleAttribute('data-kb-focus', i === nextIdx);
      }
      focusedIndex = nextIdx;
      if (nextIdx >= 0 && visibleButtons[nextIdx]) {
        visibleButtons[nextIdx]!.scrollIntoView?.({ block: 'nearest' });
      }
    };

    const selectHeading = (item: MarkdownHeadingItem): void => {
      close();
      item.targetEl.scrollIntoView?.({ block: 'start' });
      if (item.hash) {
        onNavigateHash(item.hash);
      }
    };

    const renderList = (query: string): void => {
      listEl.replaceChildren();
      visibleButtons = [];
      focusedIndex = -1;

      const normalizedQuery = query.trim().toLowerCase();
      const filtered = normalizedQuery
        ? allHeadings.filter((item) => item.text.toLowerCase().includes(normalizedQuery))
        : allHeadings;

      if (filtered.length === 0) {
        const emptyLi = doc.createElement('li');
        emptyLi.className = 'gh-readme-ext-outline-empty';
        emptyLi.textContent = allHeadings.length === 0 ? 'No headings' : 'No matching headings';
        listEl.appendChild(emptyLi);
        return;
      }

      for (const item of filtered) {
        const li = doc.createElement('li');
        li.className = 'gh-readme-ext-outline-li';

        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'gh-readme-ext-outline-item';
        btn.style.paddingLeft = `${12 + item.depth * 14}px`;
        btn.textContent = item.text;

        const isCurrent = item === activeHeading && !normalizedQuery;
        if (isCurrent) {
          btn.setAttribute('data-current', 'true');
          btn.setAttribute('aria-current', 'location');
        }

        btn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          selectHeading(item);
        });

        li.appendChild(btn);
        listEl.appendChild(li);
        visibleButtons.push(btn);
      }
    };

    filterInput.addEventListener('input', () => {
      renderList(filterInput.value);
    });

    filterInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (visibleButtons.length > 0) {
          updateKeyboardFocus((focusedIndex + 1) % visibleButtons.length);
        }
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (visibleButtons.length > 0) {
          updateKeyboardFocus(
            focusedIndex <= 0 ? visibleButtons.length - 1 : focusedIndex - 1,
          );
        }
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        const targetBtn =
          (focusedIndex >= 0 ? visibleButtons[focusedIndex] : visibleButtons[0]) ?? null;
        targetBtn?.click();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        const btn = currentTriggerBtn;
        close();
        btn?.focus();
      }
    });

    renderList('');

    pop.appendChild(searchWrap);
    pop.appendChild(listEl);
    doc.body.appendChild(pop);
    popoverEl = pop;

    filterInput.focus({ preventScroll: true });

    const currentEl = listEl.querySelector<HTMLElement>('[data-current="true"]');
    currentEl?.scrollIntoView?.({ block: 'nearest' });
  };

  // Capture phase on headerBar so clicking Outline (≡) while in custom mode opens our TOC
  // instead of GitHub's stale default-README React ActionMenu.
  headerBar.addEventListener(
    'click',
    (ev: MouseEvent) => {
      if (!isCustomModeActive()) return;
      const target = ev.target as HTMLElement | null;
      const outlineBtn = target?.closest<HTMLElement>(OUTLINE_BTN_SELECTOR) ?? null;
      if (!outlineBtn || !headerBar.contains(outlineBtn)) return;

      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();

      if (popoverEl && currentTriggerBtn === outlineBtn) {
        close();
      } else {
        openForButton(outlineBtn);
      }
    },
    { capture: true, signal },
  );

  doc.addEventListener(
    'mousedown',
    (ev: MouseEvent) => {
      if (!popoverEl) return;
      const target = ev.target as Node | null;
      if (target && (popoverEl.contains(target) || currentTriggerBtn?.contains(target))) {
        return;
      }
      close();
    },
    { capture: true, signal },
  );

  doc.addEventListener(
    'keydown',
    (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && popoverEl) {
        const btn = currentTriggerBtn;
        close();
        btn?.focus();
      }
    },
    { capture: true, signal },
  );

  win.addEventListener('resize', () => close(), { signal });

  return {
    close,
    destroy() {
      close();
      abortController.abort();
    },
  };
}
