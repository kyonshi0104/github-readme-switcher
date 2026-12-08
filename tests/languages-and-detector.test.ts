import { describe, expect, it } from 'vitest';
import {
  detectLocalizedReadmes,
  findPreferredAutoSwitchTarget,
  partitionLanguageTabs,
} from '../src/core/detector.js';
import {
  detectLanguageFromPath,
  formatDropdownLabel,
  formatTabLabel,
  resolveLanguageCode,
  resolveLanguageFromAnchorText,
} from '../src/core/languages.js';
import type { RepoContext } from '../src/core/resolver.js';

const rootContext: RepoContext = {
  owner: 'acme',
  repo: 'widget',
  ref: 'main',
  currentDir: '',
  defaultReadmePath: 'README.md',
};

describe('languages', () => {
  it('normalizes ISO codes, regional tags, and common aliases', () => {
    expect(resolveLanguageCode('ja')?.code).toBe('ja');
    expect(resolveLanguageCode('JP')?.code).toBe('ja');
    expect(resolveLanguageCode('zh_CN')?.displayCode).toBe('ZH-CN');
    expect(resolveLanguageCode('zh-Hant')?.code).toBe('zh-tw');
    expect(resolveLanguageCode('kr')?.code).toBe('ko');
    expect(resolveLanguageCode('pt_br')?.displayCode).toBe('PT-BR');
  });

  it('detects localized README filenames while rejecting false-positive suffixes', () => {
    expect(detectLanguageFromPath('README.ja.md')?.code).toBe('ja');
    expect(detectLanguageFromPath('README_zh-CN.md')?.code).toBe('zh-cn');
    expect(detectLanguageFromPath('README-ko.markdown')?.code).toBe('ko');
    expect(detectLanguageFromPath('ja.README.md')?.code).toBe('ja');
    expect(detectLanguageFromPath('docs/README.fr.md')?.code).toBe('fr');
    expect(detectLanguageFromPath('i18n/de/README.md')?.code).toBe('de');
    expect(detectLanguageFromPath('docs/pt-BR/README.md')?.code).toBe('pt-br');

    // Must reject non-language suffixes & non-language folders
    expect(detectLanguageFromPath('README.md')).toBeNull();
    expect(detectLanguageFromPath('README.old.md')).toBeNull();
    expect(detectLanguageFromPath('README.dev.md')).toBeNull();
    expect(detectLanguageFromPath('README.api.md')).toBeNull();
    expect(detectLanguageFromPath('docs/api/README.md')).toBeNull();
    expect(detectLanguageFromPath('packages/core/README.md')).toBeNull();
  });

  it('resolves language names from anchor text without false positives on short words', () => {
    expect(resolveLanguageFromAnchorText('🇯🇵 日本語')?.code).toBe('ja');
    expect(resolveLanguageFromAnchorText('[简体中文]')?.code).toBe('zh-cn');
    expect(resolveLanguageFromAnchorText('한국어')?.code).toBe('ko');
    expect(resolveLanguageFromAnchorText('no')).toBeNull();
    expect(resolveLanguageFromAnchorText('id')).toBeNull();
    expect(resolveLanguageFromAnchorText('Architecture Guide')).toBeNull();
  });

  it('formats tab and dropdown labels per specification', () => {
    const ja = resolveLanguageCode('ja')!;
    expect(formatTabLabel(ja)).toBe('README (JA)');
    expect(formatDropdownLabel(ja)).toBe('README (JA) — 日本語');
  });
});

describe('detector', () => {
  it('combines DOM file list and README links while ignoring default README and section hashes', () => {
    const container = document.createElement('article');
    container.innerHTML = `
      <p>
        <a href="/acme/widget/blob/main/README.md">English</a> |
        <a href="./docs/zh-CN/README.md">简体中文</a> |
        <a href="./docs/korean-guide.md">한국어</a> |
        <a href="./docs/README.fr.md#installation">French Section</a> |
        <a href="./CONTRIBUTING.md">Contributing</a>
      </p>
    `;

    const entries = detectLocalizedReadmes({
      context: rootContext,
      directoryFileNames: ['package.json', 'README.md', 'README.ja.md', 'README.old.md'],
      readmeRoot: container,
    });

    expect(entries.map((e) => ({ code: e.lang.code, path: e.path, source: e.source }))).toEqual([
      { code: 'ja', path: 'README.ja.md', source: 'file-list' },
      { code: 'zh-cn', path: 'docs/zh-CN/README.md', source: 'readme-link' },
      { code: 'ko', path: 'docs/korean-guide.md', source: 'readme-link' },
    ]);
  });

  it('partitions tabs in hybrid mode based on preferredLanguages and maxDirectTabs', () => {
    const container = document.createElement('div');
    const entries = detectLocalizedReadmes({
      context: rootContext,
      directoryFileNames: ['README.es.md', 'README.fr.md', 'README.ja.md', 'README.ko.md'],
      readmeRoot: container,
    });

    // When preferred is ['ja'], JA is promoted to direct tab and the remaining 3 overflow into 🌐
    const hybrid = partitionLanguageTabs(entries, ['ja'], 2);
    expect(hybrid.directTabs.map((t) => t.lang.code)).toEqual(['ja']);
    expect(hybrid.overflowTabs.map((t) => t.lang.code)).toEqual(['es', 'fr', 'ko']);

    // When total <= maxDirectTabs, show all directly without dropdown
    const small = partitionLanguageTabs(entries.slice(0, 2), ['ja'], 2);
    expect(small.directTabs.map((t) => t.lang.code)).toEqual(['es', 'fr']);
    expect(small.overflowTabs).toEqual([]);

    // Auto-switch target picks highest-priority match
    expect(findPreferredAutoSwitchTarget(entries, ['de', 'ja', 'ko'])?.path).toBe('README.ja.md');
  });
});
