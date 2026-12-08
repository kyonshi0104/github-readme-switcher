export interface RepoContext {
  owner: string;
  repo: string;
  /** Branch, tag, or commit SHA (may contain slashes, e.g. "feat/new-ui") */
  ref: string;
  /** Repo-relative directory for current page ("" at repo root, "packages/core" in subdirs) */
  currentDir: string;
  /** Repo-relative path to the page's default README (e.g. "README.md" or "packages/core/README.md") */
  defaultReadmePath: string;
}

export interface ResolvedMarkdownTarget {
  owner: string;
  repo: string;
  ref: string;
  /** Normalized repo-relative file path without leading slash, e.g. "docs/guide.md" */
  path: string;
  /** Hash including leading '#', e.g. "#installation", or "" */
  hash: string;
  /** Canonical GitHub blob pathname + hash */
  blobUrl: string;
}

const MARKDOWN_EXT_RE = /\.(?:md|markdown)$/i;
const BYPASS_QUERY_KEYS = ['plain', 'raw', 'short_path'];

export function isMarkdownPath(path: string): boolean {
  return MARKDOWN_EXT_RE.test(path);
}

export function trimSlashes(path: string): string {
  return path.replace(/^\/+|\/+$/g, '');
}

export function isSameRepoPath(a: string, b: string): boolean {
  return trimSlashes(a).toLowerCase() === trimSlashes(b).toLowerCase();
}

export function isDefaultTarget(path: string, ref: string, context: RepoContext): boolean {
  return isSameRepoPath(path, context.defaultReadmePath) && ref === context.ref;
}

export function splitHref(raw: string): { path: string; query: string; hash: string } {
  const hashIdx = raw.indexOf('#');
  const withoutHash = hashIdx === -1 ? raw : raw.slice(0, hashIdx);
  const hash = hashIdx === -1 ? '' : raw.slice(hashIdx);
  const queryIdx = withoutHash.indexOf('?');
  const path = queryIdx === -1 ? withoutHash : withoutHash.slice(0, queryIdx);
  const query = queryIdx === -1 ? '' : withoutHash.slice(queryIdx);
  return { path, query, hash };
}

/**
 * Encodes each segment of a repo path or ref while preserving '/' separators.
 */
export function encodePathSegments(path: string): string {
  return path
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function decodePathSegments(encodedPath: string): string {
  return encodedPath
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    })
    .join('/');
}

/**
 * Normalizes POSIX-style relative paths inside a repository.
 * Returns null if the relative path attempts to traverse above repository root.
 */
export function normalizeRepoPath(rawPath: string, baseDir = ''): string | null {
  const combined = rawPath.startsWith('/')
    ? rawPath.slice(1)
    : baseDir
      ? `${baseDir}/${rawPath}`
      : rawPath;

  const stack: string[] = [];
  for (const part of combined.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length === 0) {
        return null;
      }
      stack.pop();
    } else {
      stack.push(part);
    }
  }

  return stack.join('/');
}

export function getParentDir(repoFilePath: string): string {
  const normalized = trimSlashes(repoFilePath);
  const idx = normalized.lastIndexOf('/');
  return idx === -1 ? '' : normalized.slice(0, idx);
}

export function joinRepoPath(dir: string, name: string): string {
  return normalizeRepoPath(name, dir) ?? name.replace(/^\/+/, '');
}

export function buildBlobUrl(owner: string, repo: string, ref: string, filePath: string, hash = ''): string {
  const cleanHash = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : '';
  return `/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${encodePathSegments(ref)}/${encodePathSegments(filePath)}${cleanHash}`;
}

export function buildRawUrl(owner: string, repo: string, ref: string, filePath: string): string {
  return `/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/raw/${encodePathSegments(ref)}/${encodePathSegments(filePath)}`;
}

export function buildEditUrl(owner: string, repo: string, ref: string, filePath: string): string {
  return `/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/edit/${encodePathSegments(ref)}/${encodePathSegments(filePath)}`;
}

function hasBypassQueryParams(url: URL): boolean {
  for (const key of BYPASS_QUERY_KEYS) {
    if (url.searchParams.has(key)) return true;
  }
  return false;
}

/**
 * Resolves an href inside a rendered Markdown file (located at `currentFilePath`)
 * to a same-repository Markdown target if eligible for inline viewing.
 * Returns null for external links, raw/plain views, non-Markdown files, or pure same-file #hash links.
 */
export function resolveMarkdownTarget(
  rawHref: string,
  context: RepoContext,
  currentFilePath: string,
  origin = 'https://github.com',
): ResolvedMarkdownTarget | null {
  const trimmed = rawHref.trim();
  if (!trimmed || trimmed.startsWith('#') || /^(?:mailto|javascript|data|tel):/i.test(trimmed)) {
    return null;
  }

  const baseDir = getParentDir(currentFilePath);

  // Case 1: Explicit relative URL (does not start with '/' or scheme)
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !trimmed.startsWith('/')) {
    const dummyBase = `${origin}/__rel__/`;
    let parsed: URL;
    try {
      parsed = new URL(trimmed, dummyBase);
    } catch {
      return null;
    }

    if (hasBypassQueryParams(parsed)) return null;

    // Extract relative path against baseDir
    const { path: rawRelPath } = splitHref(trimmed);
    const rawSegmentsResolved = normalizeRepoPath(decodePathSegments(rawRelPath), baseDir);

    if (!rawSegmentsResolved || !isMarkdownPath(rawSegmentsResolved)) {
      return null;
    }

    const hash = parsed.hash;
    return {
      owner: context.owner,
      repo: context.repo,
      ref: context.ref,
      path: rawSegmentsResolved,
      hash,
      blobUrl: buildBlobUrl(context.owner, context.repo, context.ref, rawSegmentsResolved, hash),
    };
  }

  // Case 2: Root-relative or full URL
  let url: URL;
  try {
    url = new URL(trimmed, origin);
  } catch {
    return null;
  }

  if (url.origin !== origin) {
    return null;
  }

  if (hasBypassQueryParams(url)) {
    return null;
  }

  const repoPrefix = `/${context.owner}/${context.repo}/`.toLowerCase();
  if (!url.pathname.toLowerCase().startsWith(repoPrefix)) {
    return null;
  }

  const afterRepo = url.pathname.slice(repoPrefix.length); // e.g. "blob/main/docs/guide.md"
  if (!afterRepo.startsWith('blob/')) {
    return null;
  }

  const afterBlob = afterRepo.slice('blob/'.length);
  const encodedCurrentRef = encodePathSegments(context.ref);

  let targetRef: string;
  let encodedFilePath: string;

  if (afterBlob.startsWith(`${encodedCurrentRef}/`)) {
    targetRef = context.ref;
    encodedFilePath = afterBlob.slice(encodedCurrentRef.length + 1);
  } else if (afterBlob.startsWith(`${context.ref}/`)) {
    targetRef = context.ref;
    encodedFilePath = afterBlob.slice(context.ref.length + 1);
  } else {
    const slashIdx = afterBlob.indexOf('/');
    if (slashIdx <= 0) return null;
    targetRef = decodePathSegments(afterBlob.slice(0, slashIdx));
    encodedFilePath = afterBlob.slice(slashIdx + 1);
  }

  const normalizedPath = normalizeRepoPath(decodePathSegments(encodedFilePath));
  if (!normalizedPath || !isMarkdownPath(normalizedPath)) {
    return null;
  }

  return {
    owner: context.owner,
    repo: context.repo,
    ref: targetRef,
    path: normalizedPath,
    hash: url.hash,
    blobUrl: buildBlobUrl(context.owner, context.repo, targetRef, normalizedPath, url.hash),
  };
}

function resolveRelativeRepoPath(
  raw: string,
  baseDir: string,
): { path: string; query: string; hash: string } | null {
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('/') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    return null;
  }

  const { path: rawPath, query, hash } = splitHref(trimmed);
  const path = normalizeRepoPath(decodePathSegments(rawPath), baseDir);
  if (!path) {
    return null;
  }

  return { path, query, hash };
}

/**
 * Rewrites relative links and relative asset URLs inside a parsed Markdown root element
 * so that nested Markdown files (e.g. "docs/guide/setup.md") work seamlessly inline
 * and also display canonical GitHub URLs on hover / middle-click.
 */
export function rewriteRelativeUrlsInElement(
  root: ParentNode,
  context: RepoContext,
  filePath: string,
  ref = context.ref,
): void {
  const baseDir = getParentDir(filePath);

  // 1. Anchor hrefs
  const anchors = root.querySelectorAll<HTMLAnchorElement>('a[href]');
  for (const anchor of anchors) {
    const resolved = resolveRelativeRepoPath(anchor.getAttribute('href') ?? '', baseDir);
    if (!resolved) continue;

    anchor.setAttribute(
      'href',
      `${buildBlobUrl(context.owner, context.repo, ref, resolved.path)}${resolved.query}${resolved.hash}`,
    );
  }

  // 2. Images & media sources
  const mediaElements = root.querySelectorAll<HTMLElement>('img[src], video[src], audio[src], source[src]');
  for (const el of mediaElements) {
    const resolved = resolveRelativeRepoPath(el.getAttribute('src') ?? '', baseDir);
    if (!resolved) continue;

    el.setAttribute('src', `${buildRawUrl(context.owner, context.repo, ref, resolved.path)}${resolved.hash}`);
  }
}
