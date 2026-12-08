export type BrowserTarget = 'chrome' | 'firefox';

export interface ExtensionManifest {
  manifest_version: 3;
  default_locale: string;
  name: string;
  version: string;
  description: string;
  permissions: string[];
  icons: Record<string, string>;
  action: {
    default_title: string;
    default_popup: string;
    default_icon: Record<string, string>;
  };
  content_scripts: Array<{
    matches: string[];
    js: string[];
    css?: string[];
    run_at: 'document_start' | 'document_end' | 'document_idle';
  }>;
  browser_specific_settings?: {
    gecko: {
      id: string;
      strict_min_version: string;
    };
  };
}

const ICON_PATHS: Record<string, string> = {
  '16': 'icons/icon-16.png',
  '32': 'icons/icon-32.png',
  '48': 'icons/icon-48.png',
  '128': 'icons/icon-128.png',
};

export function createManifest(target: BrowserTarget, version = '0.1.0'): ExtensionManifest {
  const base: ExtensionManifest = {
    manifest_version: 3,
    default_locale: 'en',
    name: 'README Switcher for GitHub',
    version,
    description:
      'Adds localized README tabs and seamless inline Markdown navigation on GitHub repositories.',
    permissions: ['storage'],
    icons: { ...ICON_PATHS },
    action: {
      default_title: 'README Switcher for GitHub',
      default_popup: 'popup.html',
      default_icon: { ...ICON_PATHS },
    },
    content_scripts: [
      {
        matches: ['https://github.com/*'],
        js: ['content.js'],
        css: ['content.css'],
        run_at: 'document_idle',
      },
    ],
  };

  if (target === 'firefox') {
    return {
      ...base,
      browser_specific_settings: {
        gecko: {
          id: 'github-readme-switcher@kyonshi.com',
          strict_min_version: '115.0',
        },
      },
    };
  }

  return base;
}
