import { deriveDefaultPreferredLanguages, resolveLanguageCode } from '../core/languages.js';

export interface ExtensionSettings {
  /** Automatically switch to the first matching preferred language README on initial page load */
  autoSwitch: boolean;
  /** Ordered list of preferred canonical language codes, e.g. ["ja", "en"] */
  preferredLanguages: string[];
  /** Maximum number of non-default README tabs shown directly before overflowing into dropdown */
  maxDirectTabs: number;
  /** Show the clickable file path copy badge in the header when viewing a non-default Markdown file */
  showCopyPathButton: boolean;
  /** Show the "Open file page" external link button in the header when viewing a non-default Markdown file */
  showOpenFileButton: boolean;
}

const STORAGE_KEY = 'gh_readme_switcher_settings';

interface RawStorageArea {
  get(
    keys: string | string[] | Record<string, unknown> | null,
    callback?: (items: Record<string, unknown>) => void,
  ): Promise<Record<string, unknown>> | void;
  set(items: Record<string, unknown>, callback?: () => void): Promise<void> | void;
}

interface RawBrowserNamespace {
  storage?: {
    sync?: RawStorageArea;
    local?: RawStorageArea;
    onChanged?: {
      addListener(
        listener: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void,
      ): void;
      removeListener(
        listener: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void,
      ): void;
    };
  };
  runtime?: {
    lastError?: { message?: string };
  };
}

const memoryFallback = new Map<string, unknown>();

function getExtensionNamespace(): RawBrowserNamespace | null {
  const g = globalThis as unknown as {
    browser?: RawBrowserNamespace;
    chrome?: RawBrowserNamespace;
  };
  if (g.browser?.storage) return g.browser;
  if (g.chrome?.storage) return g.chrome;
  return null;
}

function getActiveStorageArea(): { ns: RawBrowserNamespace | null; area: RawStorageArea | null } {
  const ns = getExtensionNamespace();
  const area = ns?.storage?.sync ?? ns?.storage?.local ?? null;
  return { ns, area };
}

export function createDefaultSettings(navigatorLanguages?: readonly string[]): ExtensionSettings {
  return {
    autoSwitch: true,
    preferredLanguages: deriveDefaultPreferredLanguages(navigatorLanguages),
    maxDirectTabs: 2,
    showCopyPathButton: true,
    showOpenFileButton: true,
  };
}

export function normalizeSettings(
  raw: Partial<ExtensionSettings> | null | undefined,
  defaults = createDefaultSettings(),
): ExtensionSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...defaults };
  }

  const autoSwitch = typeof raw.autoSwitch === 'boolean' ? raw.autoSwitch : defaults.autoSwitch;

  let preferredLanguages = defaults.preferredLanguages;
  if (Array.isArray(raw.preferredLanguages)) {
    const normalized: string[] = [];
    for (const item of raw.preferredLanguages) {
      if (typeof item === 'string') {
        const resolved = resolveLanguageCode(item);
        if (resolved && !normalized.includes(resolved.code)) {
          normalized.push(resolved.code);
        }
      }
    }
    preferredLanguages = normalized;
  }

  const maxDirectTabs =
    typeof raw.maxDirectTabs === 'number' && Number.isFinite(raw.maxDirectTabs)
      ? Math.max(0, Math.min(8, Math.trunc(raw.maxDirectTabs)))
      : defaults.maxDirectTabs;

  const showCopyPathButton =
    typeof raw.showCopyPathButton === 'boolean' ? raw.showCopyPathButton : defaults.showCopyPathButton;

  const showOpenFileButton =
    typeof raw.showOpenFileButton === 'boolean' ? raw.showOpenFileButton : defaults.showOpenFileButton;

  return {
    autoSwitch,
    preferredLanguages,
    maxDirectTabs,
    showCopyPathButton,
    showOpenFileButton,
  };
}

function callStorageApi<T>(
  invoke: (callback: (result?: T) => void) => Promise<T> | void,
  ns: RawBrowserNamespace | null,
): Promise<T | undefined> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: T | undefined) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    try {
      const maybePromise = invoke((result) => {
        void ns?.runtime?.lastError;
        if (ns?.runtime?.lastError) {
          finish(undefined);
          return;
        }
        finish(result);
      });

      if (maybePromise && typeof (maybePromise as Promise<T>).then === 'function') {
        (maybePromise as Promise<T>).then((result) => finish(result)).catch(() => finish(undefined));
      }
    } catch {
      finish(undefined);
    }
  });
}

async function readStorageValue(key: string): Promise<unknown> {
  const { ns, area } = getActiveStorageArea();
  if (!area) {
    return memoryFallback.get(key);
  }

  const items = await callStorageApi<Record<string, unknown>>((cb) => area.get([key], cb), ns);
  return items?.[key];
}

async function writeStorageValue(key: string, value: unknown): Promise<void> {
  const { ns, area } = getActiveStorageArea();
  if (!area) {
    memoryFallback.set(key, value);
    return;
  }

  await callStorageApi<void>((cb) => area.set({ [key]: value }, cb), ns);
}

export async function loadSettings(): Promise<ExtensionSettings> {
  const stored = (await readStorageValue(STORAGE_KEY)) as Partial<ExtensionSettings> | undefined;
  return normalizeSettings(stored);
}

export async function saveSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const current = await loadSettings();
  const next = normalizeSettings({ ...current, ...patch }, current);
  await writeStorageValue(STORAGE_KEY, next);
  return next;
}

export function subscribeSettings(listener: (settings: ExtensionSettings) => void): () => void {
  const ns = getExtensionNamespace();
  const onChanged = ns?.storage?.onChanged;
  if (!onChanged) {
    return () => {};
  }

  const handler = (changes: Record<string, { newValue?: unknown }>) => {
    const entry = changes[STORAGE_KEY];
    if (entry) {
      listener(normalizeSettings(entry.newValue as Partial<ExtensionSettings> | undefined));
    }
  };

  onChanged.addListener(handler);
  return () => {
    onChanged.removeListener(handler);
  };
}
