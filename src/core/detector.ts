import {
  detectLanguageFromPath,
  type LanguageInfo,
  resolveLanguageFromAnchorText,
} from './languages.js';
import {
  isSameRepoPath,
  joinRepoPath,
  type RepoContext,
  resolveMarkdownTarget,
  trimSlashes,
} from './resolver.js';

export interface LocalizedReadmeEntry {
  lang: LanguageInfo;
  /** Repo-relative path, e.g. "README.ja.md" or "docs/ja/README.md" */
  path: string;
  /** Git ref to fetch from */
  ref: string;
  source: 'file-list' | 'readme-link';
}

export interface PartitionedLanguageTabs {
  directTabs: LocalizedReadmeEntry[];
  overflowTabs: LocalizedReadmeEntry[];
}

export interface DetectionInputs {
  context: RepoContext;
  /** File names (or repo-relative paths) present in the current directory's DOM file table */
  directoryFileNames: readonly string[];
  /** Optional rendered default README root element to scan for translation links */
  readmeRoot?: ParentNode | null;
  origin?: string;
}

function looksLikeTranslationTargetPath(repoPath: string, langCode: string): boolean {
  const lower = repoPath.toLowerCase();
  const baseName = lower.split('/').pop() ?? '';
  if (baseName.includes('readme') || baseName === 'index.md') {
    return true;
  }
  const primary = langCode.split('-')[0] ?? langCode;
  return baseName.includes(langCode) || baseName.includes(primary);
}

/**
 * Detects localized README files without calling the GitHub REST API,
 * combining the current directory's DOM file list and links inside the displayed README.
 */
export function detectLocalizedReadmes(inputs: DetectionInputs): LocalizedReadmeEntry[] {
  const { context, directoryFileNames, readmeRoot, origin = 'https://github.com' } = inputs;
  const byLangCode = new Map<string, LocalizedReadmeEntry>();

  // 1. Scan directory file list (highest confidence)
  for (const rawName of directoryFileNames) {
    const cleanName = trimSlashes(rawName.trim());
    if (!cleanName || cleanName.includes('/')) continue;

    const fullPath = joinRepoPath(context.currentDir, cleanName);
    if (isSameRepoPath(fullPath, context.defaultReadmePath)) {
      continue;
    }

    const lang = detectLanguageFromPath(cleanName);
    if (!lang) continue;

    if (!byLangCode.has(lang.code)) {
      byLangCode.set(lang.code, {
        lang,
        path: fullPath,
        ref: context.ref,
        source: 'file-list',
      });
    }
  }

  // 2. Scan links inside the current README
  if (readmeRoot) {
    const anchors = Array.from(readmeRoot.querySelectorAll<HTMLAnchorElement>('a[href]'));
    // Track character offset to tell whether an anchor is near the top header/banner area
    const fullText = (readmeRoot as HTMLElement).textContent ?? '';
    const topWindowText = fullText.slice(0, 1600);

    for (const anchor of anchors) {
      const rawHref = anchor.getAttribute('href');
      if (!rawHref) continue;

      const resolved = resolveMarkdownTarget(rawHref, context, context.defaultReadmePath, origin);
      if (!resolved) continue;

      // Skip links pointing back to the default README itself
      if (isSameRepoPath(resolved.path, context.defaultReadmePath)) {
        continue;
      }

      // Skip links with a specific heading hash (e.g. docs/README.ja.md#contributing is usually a section ref,
      // unless it's #readme / #top)
      if (resolved.hash && !/^#(?:readme|top)?$/i.test(resolved.hash)) {
        continue;
      }

      const pathLang = detectLanguageFromPath(resolved.path);
      let lang: LanguageInfo | null = pathLang;

      if (!lang) {
        const anchorText = anchor.textContent ?? '';
        const textLang = resolveLanguageFromAnchorText(anchorText);
        if (textLang) {
          const isNearTop = anchorText.trim().length > 0 && topWindowText.includes(anchorText.trim());
          if (isNearTop || looksLikeTranslationTargetPath(resolved.path, textLang.code)) {
            lang = textLang;
          }
        }
      }

      if (!lang) continue;

      if (!byLangCode.has(lang.code)) {
        byLangCode.set(lang.code, {
          lang,
          path: resolved.path,
          ref: resolved.ref,
          source: 'readme-link',
        });
      }
    }
  }

  return Array.from(byLangCode.values());
}

/**
 * Splits detected localized READMEs into direct tabs (shown alongside README)
 * and overflow dropdown items according to hybrid display rules.
 */
export function partitionLanguageTabs(
  entries: readonly LocalizedReadmeEntry[],
  preferredLanguages: readonly string[],
  maxDirectTabs = 2,
): PartitionedLanguageTabs {
  if (entries.length === 0) {
    return { directTabs: [], overflowTabs: [] };
  }

  const prefOrder = new Map<string, number>();
  preferredLanguages.forEach((code, idx) => {
    prefOrder.set(code.toLowerCase(), idx);
  });

  // Sort preferred languages first (preserving user preference order), then detection order
  const sorted = [...entries].sort((a, b) => {
    const rankA = prefOrder.get(a.lang.code);
    const rankB = prefOrder.get(b.lang.code);
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return 0;
  });

  if (maxDirectTabs <= 0) {
    return { directTabs: [], overflowTabs: sorted };
  }

  // If all detected languages fit within maxDirectTabs, show all directly without dropdown
  if (sorted.length <= maxDirectTabs) {
    return { directTabs: sorted, overflowTabs: [] };
  }

  // Hybrid mode: promote up to maxDirectTabs matching preferred languages to direct tabs;
  // place all remaining and non-preferred languages in the 🌐 dropdown.
  const preferredMatches = sorted.filter((entry) => prefOrder.has(entry.lang.code));
  const directCount = Math.min(preferredMatches.length, maxDirectTabs);

  const directTabs = sorted.slice(0, directCount);
  const overflowTabs = sorted.slice(directCount);

  return { directTabs, overflowTabs };
}

/**
 * Picks the highest-priority localized README matching `preferredLanguages` for initial auto-switch.
 */
export function findPreferredAutoSwitchTarget(
  entries: readonly LocalizedReadmeEntry[],
  preferredLanguages: readonly string[],
): LocalizedReadmeEntry | null {
  for (const code of preferredLanguages) {
    const normalized = code.toLowerCase();
    const match = entries.find((entry) => entry.lang.code === normalized);
    if (match) return match;
  }
  return null;
}
