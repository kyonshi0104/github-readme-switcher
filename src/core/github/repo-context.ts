import {
  decodePathSegments,
  encodePathSegments,
  joinRepoPath,
  type RepoContext,
  splitHref,
  trimSlashes,
} from '../resolver.js';
import { findDeep, parseEmbeddedPayloads } from './embedded-data.js';

const RESERVED_TOP_LEVEL_PATHS = new Set([
  'about',
  'account',
  'apps',
  'codespaces',
  'collections',
  'contact',
  'customer-stories',
  'dashboard',
  'enterprise',
  'events',
  'explore',
  'features',
  'gist',
  'issues',
  'join',
  'login',
  'marketplace',
  'new',
  'notifications',
  'organizations',
  'orgs',
  'pricing',
  'pulls',
  'readme',
  'search',
  'security',
  'sessions',
  'settings',
  'signup',
  'sponsors',
  'team',
  'topics',
  'trending',
  'users',
]);

interface EmbeddedPayloadInfo {
  owner?: string;
  repo?: string;
  ref?: string;
  currentDir?: string;
  defaultReadmePath?: string;
  fileNames: string[];
}

function findNestedRefName(obj: unknown): string | undefined {
  return findDeep(
    obj,
    (rec) => {
      const refInfo = rec.refInfo as Record<string, unknown> | undefined;
      return refInfo && typeof refInfo === 'object' && typeof refInfo.name === 'string' && refInfo.name
        ? refInfo.name
        : undefined;
    },
    3,
    { traverseArrays: false },
  );
}

function readEmbeddedPayloadInfo(doc: Document): EmbeddedPayloadInfo {
  const info: EmbeddedPayloadInfo = { fileNames: [] };

  for (const parsed of parseEmbeddedPayloads(doc)) {
    const payload = (parsed.payload ?? parsed) as Record<string, unknown>;
    if (!payload || typeof payload !== 'object') continue;

    const repoObj = (payload.repo ??
      (payload.codeViewLayoutRoute as Record<string, unknown> | undefined)?.repo) as
      | Record<string, unknown>
      | undefined;
    if (repoObj && typeof repoObj === 'object') {
      if (typeof repoObj.ownerLogin === 'string') info.owner ??= repoObj.ownerLogin;
      if (typeof repoObj.name === 'string') info.repo ??= repoObj.name;
    }

    info.ref ??= findNestedRefName(payload);

    const routeObj = (payload.codeViewRepoRoute ??
      payload.codeViewTreeRoute ??
      payload) as Record<string, unknown>;

    if (typeof routeObj.path === 'string') {
      info.currentDir ??= trimSlashes(routeObj.path);
    } else if (typeof payload.path === 'string') {
      info.currentDir ??= trimSlashes(payload.path);
    }

    const treeObj = (routeObj.tree ?? payload.tree) as Record<string, unknown> | undefined;
    if (treeObj && Array.isArray(treeObj.items)) {
      for (const item of treeObj.items) {
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const contentType = rec.contentType;
          if (typeof rec.name === 'string' && (!contentType || contentType === 'file')) {
            if (!info.fileNames.includes(rec.name)) {
              info.fileNames.push(rec.name);
            }
          }
        }
      }
    }

    const overview = (routeObj.overview ?? payload.overview) as Record<string, unknown> | undefined;
    if (overview && Array.isArray(overview.overviewFiles)) {
      for (const file of overview.overviewFiles) {
        if (file && typeof file === 'object') {
          const rec = file as Record<string, unknown>;
          if (rec.preferredFileType === 'readme' && typeof rec.path === 'string') {
            info.defaultReadmePath ??= rec.path.replace(/^\/+/, '');
          }
        }
      }
    }
  }

  return info;
}

export interface ExtractedRepoContext {
  context: RepoContext;
  fileNames: string[];
}

/**
 * Extracts repository context (`owner`, `repo`, `ref`, `currentDir`, `defaultReadmePath`)
 * and embedded directory file names from the current URL and GitHub DOM without network/API requests.
 * Returns null if the current page is not a repository root or directory `/tree/...` page.
 */
export function extractRepoContext(doc: Document, loc: Location | URL): ExtractedRepoContext | null {
  const segments = loc.pathname.split('/').filter((s) => s.length > 0);
  if (segments.length < 2) return null;

  const owner = decodeURIComponent(segments[0]!);
  const repo = decodeURIComponent(segments[1]!);
  if (RESERVED_TOP_LEVEL_PATHS.has(owner.toLowerCase())) {
    return null;
  }

  // Only activate on `/{owner}/{repo}` or `/{owner}/{repo}/tree/{ref}[/{dir...}]`
  const isRepoRoot = segments.length === 2;
  const isTreePage = segments.length >= 4 && segments[2] === 'tree';
  if (!isRepoRoot && !isTreePage) {
    return null;
  }

  const embedded = readEmbeddedPayloadInfo(doc);

  let ref = embedded.ref ?? '';
  let currentDir = embedded.currentDir ?? '';

  if (!ref) {
    const branchButton = doc.querySelector<HTMLElement>(
      '#branch-picker-repos-header-ref-selector span, [data-hotkey="w"] span, button[id*="ref-picker"] [data-component="text"], summary[title="Switch branches or tags"] span',
    );
    const pickerRef = branchButton?.textContent?.trim() ?? '';

    if (isRepoRoot) {
      if (pickerRef) {
        ref = pickerRef;
      } else {
        const repoPrefix = `/${owner}/${repo}/`;
        const dirTableLink = doc.querySelector<HTMLAnchorElement>(
          `.react-directory-filename-column a[href^="${repoPrefix}blob/"], a[href^="${repoPrefix}edit/"]`,
        );
        const sampleHref = dirTableLink?.getAttribute('href') ?? '';
        if (sampleHref) {
          const rest = sampleHref.slice(repoPrefix.length).replace(/^(?:edit|blob)\//, '');
          const lastSlash = rest.lastIndexOf('/');
          if (lastSlash > 0) {
            ref = decodePathSegments(rest.slice(0, lastSlash));
          }
        }
      }
      if (!ref) ref = 'HEAD';
      currentDir = '';
    } else if (isTreePage) {
      const treeTail = segments.slice(3).map((s) => decodeURIComponent(s));
      const joinedTail = treeTail.join('/');
      if (pickerRef && (joinedTail === pickerRef || joinedTail.startsWith(`${pickerRef}/`))) {
        ref = pickerRef;
        currentDir = joinedTail.slice(pickerRef.length).replace(/^\/+/, '');
      } else {
        ref = treeTail[0]!;
        currentDir = treeTail.slice(1).join('/');
      }
    }
  } else if (isTreePage && !embedded.currentDir) {
    const treeTail = decodePathSegments(segments.slice(3).join('/'));
    if (treeTail === ref) {
      currentDir = '';
    } else if (treeTail.startsWith(`${ref}/`)) {
      currentDir = treeTail.slice(ref.length + 1);
    }
  } else if (isRepoRoot) {
    currentDir = '';
  }

  let defaultReadmePath = embedded.defaultReadmePath ?? '';
  if (!defaultReadmePath) {
    const domFiles = collectDirectoryFileNames(doc, owner, repo, ref, currentDir, embedded.fileNames);
    const matchedReadme = domFiles.find((name) => /^readme(?:\.(?:md|markdown))?$/i.test(name));
    defaultReadmePath = joinRepoPath(currentDir, matchedReadme ?? 'README.md');
  }

  return {
    context: {
      owner: embedded.owner ?? owner,
      repo: embedded.repo ?? repo,
      ref,
      currentDir,
      defaultReadmePath,
    },
    fileNames: embedded.fileNames,
  };
}

/**
 * Collects file names in the current directory from both embedded tree data and DOM file table links.
 */
export function collectDirectoryFileNames(
  doc: Document,
  owner: string,
  repo: string,
  ref: string,
  currentDir: string,
  seedNames?: readonly string[],
): string[] {
  const names = new Set<string>(seedNames ?? readEmbeddedPayloadInfo(doc).fileNames);

  const blobPrefix = `/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${encodePathSegments(ref)}/`;
  const dirPrefix = currentDir ? `${encodePathSegments(currentDir)}/` : '';
  const expectedPrefix = `${blobPrefix}${dirPrefix}`.toLowerCase();

  const anchors = doc.querySelectorAll<HTMLAnchorElement>(
    '.react-directory-filename-column a[href], .js-navigation-open[href], table a[href*="/blob/"], [aria-labelledby="folders-and-files"] a[href*="/blob/"]',
  );

  for (const anchor of anchors) {
    const { path: cleanPath } = splitHref(anchor.getAttribute('href') ?? '');

    if (cleanPath.toLowerCase().startsWith(expectedPrefix)) {
      const remainder = cleanPath.slice(expectedPrefix.length);
      if (remainder && !remainder.includes('/')) {
        names.add(decodePathSegments(remainder));
      }
    }
  }

  return Array.from(names);
}
