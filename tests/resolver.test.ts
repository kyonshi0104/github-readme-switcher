import { describe, expect, it } from 'vitest';
import {
  isDefaultTarget,
  isSameRepoPath,
  normalizeRepoPath,
  type RepoContext,
  resolveMarkdownTarget,
  rewriteRelativeUrlsInElement,
  splitHref,
  trimSlashes,
} from '../src/core/resolver.js';

const slashBranchContext: RepoContext = {
  owner: 'kyonshi',
  repo: 'my-tool',
  ref: 'feat/new-ui',
  currentDir: '',
  defaultReadmePath: 'README.md',
};

describe('resolver', () => {
  it('normalizes relative repository paths and blocks traversal above root', () => {
    expect(normalizeRepoPath('./setup.md', 'docs/guides')).toBe('docs/guides/setup.md');
    expect(normalizeRepoPath('../architecture.md', 'docs/guides')).toBe('docs/architecture.md');
    expect(normalizeRepoPath('../../README.md', 'docs/guides')).toBe('README.md');
    expect(normalizeRepoPath('../../../outside.md', 'docs/guides')).toBeNull();
  });

  it('resolves relative and GitHub blob Markdown links including slash refs and hashes', () => {
    // Relative link from nested file
    const rel = resolveMarkdownTarget('./api.md#auth', slashBranchContext, 'docs/guide.md');
    expect(rel).toEqual({
      owner: 'kyonshi',
      repo: 'my-tool',
      ref: 'feat/new-ui',
      path: 'docs/api.md',
      hash: '#auth',
      blobUrl: '/kyonshi/my-tool/blob/feat/new-ui/docs/api.md#auth',
    });

    // Already-prefixed GitHub blob link with slash-containing branch
    const abs = resolveMarkdownTarget(
      '/kyonshi/my-tool/blob/feat/new-ui/packages/core/README.ja.md#usage',
      slashBranchContext,
      'README.md',
    );
    expect(abs?.path).toBe('packages/core/README.ja.md');
    expect(abs?.ref).toBe('feat/new-ui');
    expect(abs?.hash).toBe('#usage');
  });

  it('rejects external repos, non-markdown files, raw/plain views, and pure hashes', () => {
    expect(resolveMarkdownTarget('#install', slashBranchContext, 'README.md')).toBeNull();
    expect(
      resolveMarkdownTarget('https://github.com/other/repo/blob/main/README.md', slashBranchContext, 'README.md'),
    ).toBeNull();
    expect(
      resolveMarkdownTarget('/kyonshi/my-tool/blob/feat/new-ui/src/index.ts', slashBranchContext, 'README.md'),
    ).toBeNull();
    expect(
      resolveMarkdownTarget(
        '/kyonshi/my-tool/blob/feat/new-ui/README.md?plain=1',
        slashBranchContext,
        'README.md',
      ),
    ).toBeNull();
    expect(
      resolveMarkdownTarget('/kyonshi/my-tool/raw/feat/new-ui/README.md', slashBranchContext, 'README.md'),
    ).toBeNull();
  });

  it('rewrites relative links and relative media inside nested Markdown elements', () => {
    const div = document.createElement('div');
    div.innerHTML = `
      <a id="rel-md" href="./next.md#step-2">Next</a>
      <a id="parent-md" href="../README.md">Back</a>
      <a id="hash-only" href="#overview">Overview</a>
      <img id="rel-img" src="../assets/diagram.png" />
      <img id="abs-img" src="https://camo.githubusercontent.com/abc/123" />
    `;

    rewriteRelativeUrlsInElement(div, slashBranchContext, 'docs/tutorial/intro.md');

    expect(div.querySelector('#rel-md')?.getAttribute('href')).toBe(
      '/kyonshi/my-tool/blob/feat/new-ui/docs/tutorial/next.md#step-2',
    );
    expect(div.querySelector('#parent-md')?.getAttribute('href')).toBe(
      '/kyonshi/my-tool/blob/feat/new-ui/docs/README.md',
    );
    expect(div.querySelector('#hash-only')?.getAttribute('href')).toBe('#overview');
    expect(div.querySelector('#rel-img')?.getAttribute('src')).toBe(
      '/kyonshi/my-tool/raw/feat/new-ui/docs/assets/diagram.png',
    );
    expect(div.querySelector('#abs-img')?.getAttribute('src')).toBe(
      'https://camo.githubusercontent.com/abc/123',
    );
  });

  it('handles %2F-encoded path segments and multi-level .. parent traversal in resolveMarkdownTarget', () => {
    const encodedRel = resolveMarkdownTarget(
      './guides%2Fgetting%20started.md?foo=1#setup',
      slashBranchContext,
      'docs/README.md',
    );
    expect(encodedRel).toEqual({
      owner: 'kyonshi',
      repo: 'my-tool',
      ref: 'feat/new-ui',
      path: 'docs/guides/getting started.md',
      hash: '#setup',
      blobUrl: '/kyonshi/my-tool/blob/feat/new-ui/docs/guides/getting%20started.md#setup',
    });

    const encodedBlob = resolveMarkdownTarget(
      '/kyonshi/my-tool/blob/feat%2Fnew-ui/docs%2Fapi.md#endpoints',
      slashBranchContext,
      'README.md',
    );
    expect(encodedBlob?.ref).toBe('feat/new-ui');
    expect(encodedBlob?.path).toBe('docs/api.md');
    expect(encodedBlob?.hash).toBe('#endpoints');

    const parentToRoot = resolveMarkdownTarget(
      '../../README.ja.md#top',
      slashBranchContext,
      'docs/guides/intro.md',
    );
    expect(parentToRoot?.path).toBe('README.ja.md');
    expect(parentToRoot?.hash).toBe('#top');

    const encodedParent = resolveMarkdownTarget(
      '..%2F..%2FREADME.md',
      slashBranchContext,
      'docs/guides/intro.md',
    );
    expect(encodedParent?.path).toBe('README.md');

    expect(
      resolveMarkdownTarget('../../../outside.md', slashBranchContext, 'docs/guides/intro.md'),
    ).toBeNull();
  });

  it('rewrites %2F-encoded and .. parent URLs while leaving out-of-root .. URLs untouched', () => {
    const div = document.createElement('div');
    div.innerHTML = `
      <a id="encoded-slash-link" href="./sub%2Fdir/guide.md?tab=1#intro">Guide</a>
      <a id="to-root-link" href="../../README.md">Root</a>
      <a id="above-root-link" href="../../../secret.md">Outside</a>
      <img id="encoded-slash-img" src="../assets%2Ficons/logo.svg#dark" />
      <img id="to-root-img" src="../../banner.png" />
      <img id="above-root-img" src="../../../secret.png" />
    `;

    rewriteRelativeUrlsInElement(div, slashBranchContext, 'docs/tutorial/intro.md');

    expect(div.querySelector('#encoded-slash-link')?.getAttribute('href')).toBe(
      '/kyonshi/my-tool/blob/feat/new-ui/docs/tutorial/sub/dir/guide.md?tab=1#intro',
    );
    expect(div.querySelector('#to-root-link')?.getAttribute('href')).toBe(
      '/kyonshi/my-tool/blob/feat/new-ui/README.md',
    );
    expect(div.querySelector('#above-root-link')?.getAttribute('href')).toBe('../../../secret.md');
    expect(div.querySelector('#encoded-slash-img')?.getAttribute('src')).toBe(
      '/kyonshi/my-tool/raw/feat/new-ui/docs/assets/icons/logo.svg#dark',
    );
    expect(div.querySelector('#to-root-img')?.getAttribute('src')).toBe(
      '/kyonshi/my-tool/raw/feat/new-ui/banner.png',
    );
    expect(div.querySelector('#above-root-img')?.getAttribute('src')).toBe('../../../secret.png');
  });

  it('compares repo paths case-insensitively and splits hrefs into path, query, and hash', () => {
    expect(trimSlashes('///docs/guides///')).toBe('docs/guides');
    expect(isSameRepoPath('/README.MD/', 'readme.md')).toBe(true);
    expect(isSameRepoPath('docs/guide.md', 'docs/other.md')).toBe(false);
    expect(isDefaultTarget('/readme.md', 'feat/new-ui', slashBranchContext)).toBe(true);
    expect(isDefaultTarget('README.md', 'main', slashBranchContext)).toBe(false);

    expect(splitHref('./guide.md?tab=1#install')).toEqual({
      path: './guide.md',
      query: '?tab=1',
      hash: '#install',
    });
    expect(splitHref('./guide.md#install?not-query')).toEqual({
      path: './guide.md',
      query: '',
      hash: '#install?not-query',
    });
  });
});
