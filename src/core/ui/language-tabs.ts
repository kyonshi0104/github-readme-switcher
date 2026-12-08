import type { LocalizedReadmeEntry } from '../detector.js';
import type { ReadmeOverviewDom } from '../github/overview-dom.js';
import { formatDropdownLabel, formatTabLabel } from '../languages.js';
import {
  BOOK_ICON_SVG,
  CARET_ICON_SVG,
  CHECK_ICON_SVG,
  GLOBE_ICON_SVG,
  parseSvg,
} from './icons.js';

export interface LanguageTabsHandlers {
  onSelectDefaultReadme: () => void;
  onSelectLocalizedReadme: (entry: LocalizedReadmeEntry) => void;
}

export interface LanguageTabsController {
  syncSelection(active: { path: string; ref: string; isDefault: boolean } | null): void;
  setNativeTabsSuppressed(suppressed: boolean): void;
  destroy(): void;
}

function makeEntryKey(path: string, ref: string): string {
  return `${ref}:${path.toLowerCase()}`;
}

function setInteractiveTabSelected(el: HTMLElement, selected: boolean, useAriaCurrent: boolean): void {
  if (useAriaCurrent) {
    if (selected) {
      el.setAttribute('aria-current', 'page');
    } else {
      el.removeAttribute('aria-current');
    }
  }
  if (el.getAttribute('role') === 'tab' || !useAriaCurrent) {
    el.setAttribute('aria-selected', String(selected));
  }
  el.toggleAttribute('data-active', selected);
}

/**
 * Mounts localized README direct tabs (cloning native Primer UnderlineNav item classes when present)
 * and the overflow 🌐 language dropdown menu.
 */
export function mountLanguageTabs(
  doc: Document,
  dom: ReadmeOverviewDom,
  directTabs: readonly LocalizedReadmeEntry[],
  overflowTabs: readonly LocalizedReadmeEntry[],
  handlers: LanguageTabsHandlers,
  signal: AbortSignal,
): LanguageTabsController {
  const createdNodes: HTMLElement[] = [];
  const tabElementsByKey = new Map<string, HTMLElement>();
  const dropdownItemsByKey = new Map<string, HTMLButtonElement>();
  let syntheticDefaultTab: HTMLButtonElement | null = null;
  let dropdownTrigger: HTMLElement | null = null;
  let dropdownTriggerLabel: HTMLSpanElement | null = null;
  let dropdownMenu: HTMLDivElement | null = null;
  let suppressedSubdirTitleEl: HTMLElement | null = null;

  const usesNativeUnderlineItem = Boolean(
    dom.nativeTabList &&
      dom.nativeReadmeTab &&
      dom.nativeReadmeTab.className.trim().length > 0,
  );
  const usesAriaCurrent = Boolean(
    dom.nativeReadmeTab &&
      (dom.nativeReadmeTab.hasAttribute('aria-current') || dom.nativeReadmeTab.tagName === 'A'),
  );

  const setOverflowLabel = (matchedEntry: LocalizedReadmeEntry | null): void => {
    if (!dropdownTriggerLabel) return;
    const label = matchedEntry ? formatTabLabel(matchedEntry.lang) : `+${overflowTabs.length}`;
    dropdownTriggerLabel.textContent = label;
    dropdownTriggerLabel.setAttribute('data-content', label);
  };

  const setNativeTabsSuppressed = (suppressed: boolean): void => {
    if (!dom.nativeTabList) return;
    const allNativeTabs = dom.nativeTabList.querySelectorAll<HTMLElement>('[role="tab"], a, button');
    for (const tab of allNativeTabs) {
      if (tab.closest('[data-gh-readme-ext-ui]')) continue;
      tab.toggleAttribute('data-gh-readme-ext-suppressed-active', suppressed);
    }
  };

  const appendTabIcon = (tabEl: HTMLElement, svgMarkup: string, alwaysShow = false): void => {
    const svg = parseSvg(doc, svgMarkup);
    const nativeSvg = dom.nativeReadmeTab?.querySelector('svg');
    if (nativeSvg) {
      if (nativeSvg.parentElement && nativeSvg.parentElement !== dom.nativeReadmeTab) {
        const clonedWrapper = nativeSvg.parentElement.cloneNode(false) as HTMLElement;
        clonedWrapper.appendChild(svg);
        tabEl.appendChild(clonedWrapper);
        return;
      }
      tabEl.appendChild(svg);
      return;
    }

    const iconWrap = doc.createElement('span');
    iconWrap.setAttribute('data-component', 'icon');
    iconWrap.className = alwaysShow
      ? 'gh-readme-ext-leading-icon gh-readme-ext-leading-icon--always'
      : 'gh-readme-ext-leading-icon';
    iconWrap.appendChild(svg);
    tabEl.appendChild(iconWrap);
  };

  const createTabElement = (
    label: string,
    titleText: string,
    iconSvg = BOOK_ICON_SVG,
    alwaysShowIcon = false,
  ): { interactiveEl: HTMLElement; labelEl: HTMLSpanElement } => {
    let interactiveEl: HTMLElement;

    if (usesNativeUnderlineItem && dom.nativeReadmeTab) {
      if (dom.nativeReadmeTab.tagName === 'A') {
        const a = doc.createElement('a');
        a.href = '#';
        interactiveEl = a;
      } else {
        const btn = doc.createElement('button');
        btn.type = 'button';
        interactiveEl = btn;
      }
      const cleanedClass = dom.nativeReadmeTab.className
        .split(/\s+/)
        .filter((c) => c && c !== 'selected')
        .join(' ');
      interactiveEl.className = `${cleanedClass} gh-readme-ext-cloned-tab`;
      const nativeRole = dom.nativeReadmeTab.getAttribute('role');
      if (nativeRole) {
        interactiveEl.setAttribute('role', nativeRole);
      }
    } else {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'gh-readme-ext-tab';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', 'false');
      interactiveEl = btn;
    }

    interactiveEl.title = titleText;
    appendTabIcon(interactiveEl, iconSvg, alwaysShowIcon);

    const nativeTextSpan = dom.nativeReadmeTab?.querySelector<HTMLElement>('[data-component="text"]');
    const span = doc.createElement('span');
    if (nativeTextSpan?.className) {
      span.className = nativeTextSpan.className;
    } else {
      span.className = 'gh-readme-ext-tab-label';
    }
    span.setAttribute('data-component', 'text');
    span.setAttribute('data-content', label);
    span.textContent = label;
    interactiveEl.appendChild(span);

    return { interactiveEl, labelEl: span };
  };

  const hasLocalizedTabs = directTabs.length > 0 || overflowTabs.length > 0;
  if (hasLocalizedTabs) {
    let mountParent: HTMLElement;
    let insertBeforeNode: ChildNode | null = null;
    let nativeLiClass = '';

    if (dom.nativeTabList) {
      mountParent = dom.nativeTabList;
      let readmeTabItem: HTMLElement | null = dom.nativeReadmeTab;
      while (readmeTabItem && readmeTabItem.parentElement !== dom.nativeTabList) {
        readmeTabItem = readmeTabItem.parentElement;
      }
      if (readmeTabItem?.tagName === 'LI') {
        nativeLiClass = readmeTabItem.className;
      }
      insertBeforeNode = readmeTabItem ? readmeTabItem.nextSibling : null;
    } else {
      // Subdirectory `/tree/{ref}/{dir}` header bar without an existing UnderlineNav
      const tabBar = doc.createElement('div');
      tabBar.className = 'gh-readme-ext-subdir-tablist';
      tabBar.setAttribute('role', 'tablist');
      tabBar.setAttribute('data-gh-readme-ext-ui', 'tablist');

      const leftTitleCandidate = Array.from(dom.headerBar.children).find(
        (child): child is HTMLElement =>
          child instanceof HTMLElement &&
          child !== dom.rightActionsContainer &&
          !child.contains(dom.rightActionsContainer) &&
          /readme/i.test(child.textContent ?? ''),
      );
      if (leftTitleCandidate) {
        suppressedSubdirTitleEl = leftTitleCandidate;
        suppressedSubdirTitleEl.setAttribute('data-gh-readme-ext-hidden-title', 'true');
      }

      const defaultBuilt = createTabElement('README', 'Default README', BOOK_ICON_SVG, true);
      syntheticDefaultTab = defaultBuilt.interactiveEl as HTMLButtonElement;
      syntheticDefaultTab.setAttribute('aria-selected', 'true');
      syntheticDefaultTab.addEventListener(
        'click',
        (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          handlers.onSelectDefaultReadme();
        },
        { signal },
      );
      tabBar.appendChild(syntheticDefaultTab);

      dom.headerBar.insertBefore(tabBar, dom.headerBar.firstChild);
      createdNodes.push(tabBar);
      mountParent = tabBar;
      insertBeforeNode = null;
    }

    const wrapForTabList = (el: HTMLElement, extraLiClass = ''): HTMLElement => {
      if (mountParent.tagName === 'UL') {
        const li = doc.createElement('li');
        li.className = [nativeLiClass, 'gh-readme-ext-tab-li', extraLiClass].filter(Boolean).join(' ');
        li.setAttribute('data-gh-readme-ext-ui', 'tab-item');
        li.appendChild(el);
        return li;
      }
      el.setAttribute('data-gh-readme-ext-ui', 'tab-item');
      return el;
    };

    for (const entry of directTabs) {
      const { interactiveEl } = createTabElement(
        formatTabLabel(entry.lang),
        `${entry.lang.nativeName} (${entry.path})`,
        BOOK_ICON_SVG,
      );
      interactiveEl.addEventListener(
        'click',
        (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          handlers.onSelectLocalizedReadme(entry);
        },
        { signal },
      );
      tabElementsByKey.set(makeEntryKey(entry.path, entry.ref), interactiveEl);
      const wrapped = wrapForTabList(interactiveEl);
      mountParent.insertBefore(wrapped, insertBeforeNode);
      createdNodes.push(wrapped);
    }

    if (overflowTabs.length > 0) {
      const dropdownWrap = doc.createElement('div');
      dropdownWrap.className = 'gh-readme-ext-dropdown';

      const triggerBuilt = createTabElement('', 'More README languages', GLOBE_ICON_SVG, true);
      dropdownTrigger = triggerBuilt.interactiveEl;
      dropdownTrigger.classList.add('gh-readme-ext-dropdown-trigger');
      dropdownTrigger.setAttribute('aria-haspopup', 'menu');
      dropdownTrigger.setAttribute('aria-expanded', 'false');
      dropdownTrigger.appendChild(parseSvg(doc, CARET_ICON_SVG));
      dropdownTriggerLabel = triggerBuilt.labelEl;
      setOverflowLabel(null);

      dropdownMenu = doc.createElement('div');
      dropdownMenu.className = 'gh-readme-ext-dropdown-menu';
      dropdownMenu.setAttribute('role', 'menu');
      dropdownMenu.setAttribute('data-gh-readme-ext-ui', 'dropdown-menu');
      dropdownMenu.hidden = true;

      const win = doc.defaultView ?? window;

      const closeDropdown = () => {
        if (dropdownMenu && dropdownTrigger) {
          dropdownMenu.hidden = true;
          dropdownTrigger.setAttribute('aria-expanded', 'false');
        }
      };

      const positionDropdownMenu = (): void => {
        if (!dropdownMenu || !dropdownTrigger) return;
        const rect = dropdownTrigger.getBoundingClientRect();
        const viewportWidth = doc.documentElement.clientWidth || win.innerWidth || 1024;
        const viewportHeight = doc.documentElement.clientHeight || win.innerHeight || 768;
        const menuWidth = Math.max(220, dropdownMenu.offsetWidth || 220);
        const menuHeight = dropdownMenu.offsetHeight || 0;
        const leftPx = Math.max(8, Math.min(rect.left, viewportWidth - menuWidth - 8));
        let topPx = rect.bottom + 4;
        if (menuHeight > 0 && topPx + menuHeight > viewportHeight - 8 && rect.top - menuHeight - 4 >= 8) {
          topPx = rect.top - menuHeight - 4;
        }
        dropdownMenu.style.top = `${Math.round(topPx)}px`;
        dropdownMenu.style.left = `${Math.round(leftPx)}px`;
      };

      for (const entry of overflowTabs) {
        const item = doc.createElement('button');
        item.type = 'button';
        item.className = 'gh-readme-ext-dropdown-item';
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', 'false');
        item.title = entry.path;

        item.appendChild(parseSvg(doc, CHECK_ICON_SVG));
        const textSpan = doc.createElement('span');
        textSpan.className = 'gh-readme-ext-dropdown-item-text';
        textSpan.textContent = formatDropdownLabel(entry.lang);
        item.appendChild(textSpan);

        item.addEventListener(
          'click',
          (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            closeDropdown();
            handlers.onSelectLocalizedReadme(entry);
          },
          { signal },
        );

        dropdownItemsByKey.set(makeEntryKey(entry.path, entry.ref), item);
        dropdownMenu.appendChild(item);
      }

      dropdownTrigger.addEventListener(
        'click',
        (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (!dropdownMenu || !dropdownTrigger) return;
          const nextOpen = dropdownMenu.hidden;
          dropdownMenu.hidden = !nextOpen;
          dropdownTrigger.setAttribute('aria-expanded', String(nextOpen));
          if (nextOpen) {
            positionDropdownMenu();
          }
        },
        { signal },
      );

      doc.addEventListener(
        'mousedown',
        (ev) => {
          if (!dropdownMenu || dropdownMenu.hidden) return;
          const target = ev.target as Node | null;
          if (target && (dropdownWrap.contains(target) || dropdownMenu.contains(target))) {
            return;
          }
          closeDropdown();
        },
        { capture: true, signal },
      );

      doc.addEventListener(
        'keydown',
        (ev) => {
          if (ev.key === 'Escape' && dropdownMenu && !dropdownMenu.hidden) {
            closeDropdown();
            dropdownTrigger?.focus();
          }
        },
        { signal },
      );

      win.addEventListener('resize', closeDropdown, { signal });
      win.addEventListener('scroll', closeDropdown, { passive: true, signal });

      dropdownWrap.appendChild(dropdownTrigger);
      if (doc.body) {
        doc.body.appendChild(dropdownMenu);
        createdNodes.push(dropdownMenu);
      } else {
        dropdownWrap.appendChild(dropdownMenu);
      }

      const wrapped = wrapForTabList(dropdownWrap, 'gh-readme-ext-dropdown-li');
      mountParent.insertBefore(wrapped, insertBeforeNode);
      createdNodes.push(wrapped);
    }
  }

  return {
    syncSelection(active) {
      const activeKey = active && !active.isDefault ? makeEntryKey(active.path, active.ref) : null;

      for (const [key, tabEl] of tabElementsByKey) {
        setInteractiveTabSelected(tabEl, activeKey !== null && key === activeKey, usesAriaCurrent);
      }

      if (syntheticDefaultTab) {
        setInteractiveTabSelected(syntheticDefaultTab, Boolean(active?.isDefault), false);
      }

      setNativeTabsSuppressed(active !== null && !active.isDefault);

      if (dropdownTrigger) {
        let matchedOverflow: LocalizedReadmeEntry | null = null;
        for (const entry of overflowTabs) {
          const itemKey = makeEntryKey(entry.path, entry.ref);
          const itemBtn = dropdownItemsByKey.get(itemKey);
          const isMatch = activeKey !== null && itemKey === activeKey;
          if (isMatch) matchedOverflow = entry;
          if (itemBtn) {
            itemBtn.setAttribute('aria-checked', String(isMatch));
            itemBtn.toggleAttribute('data-checked', isMatch);
          }
        }

        setInteractiveTabSelected(dropdownTrigger, matchedOverflow !== null, usesAriaCurrent);
        setOverflowLabel(matchedOverflow);
      }
    },

    setNativeTabsSuppressed,

    destroy() {
      setNativeTabsSuppressed(false);
      if (suppressedSubdirTitleEl) {
        suppressedSubdirTitleEl.removeAttribute('data-gh-readme-ext-hidden-title');
      }
      for (const node of createdNodes) {
        node.remove();
      }
    },
  };
}
