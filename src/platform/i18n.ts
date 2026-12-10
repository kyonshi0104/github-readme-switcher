export type MessageKey =
  | 'popup_saved'
  | 'popup_auto_switch_label'
  | 'popup_auto_switch_desc'
  | 'popup_preferred_langs_label'
  | 'popup_preferred_langs_desc'
  | 'popup_preferred_langs_aria'
  | 'popup_preferred_langs_empty'
  | 'popup_add_lang_aria'
  | 'popup_add_btn'
  | 'popup_move_up'
  | 'popup_move_down'
  | 'popup_remove'
  | 'popup_max_direct_tabs_label'
  | 'popup_max_direct_tabs_desc'
  | 'popup_max_direct_tabs_zero'
  | 'popup_show_copy_path_label'
  | 'popup_show_copy_path_desc'
  | 'popup_show_open_file_label'
  | 'popup_show_open_file_desc';

const DEFAULT_MESSAGES: Record<MessageKey, string> = {
  popup_saved: 'Saved',
  popup_auto_switch_label: 'Auto-switch to preferred language',
  popup_auto_switch_desc: 'Automatically open a preferred README on first load',
  popup_preferred_langs_label: 'Preferred languages',
  popup_preferred_langs_desc: 'Priority order for direct tabs and auto-switching',
  popup_preferred_langs_aria: 'Preferred languages list',
  popup_preferred_langs_empty: 'No preferred languages set',
  popup_add_lang_aria: 'Language to add',
  popup_add_btn: 'Add',
  popup_move_up: 'Move up',
  popup_move_down: 'Move down',
  popup_remove: 'Remove',
  popup_max_direct_tabs_label: 'Max direct tabs',
  popup_max_direct_tabs_desc: 'Extra languages appear in the 🌐 menu',
  popup_max_direct_tabs_zero: '0 (All in 🌐)',
  popup_show_copy_path_label: 'Show copy path button',
  popup_show_copy_path_desc: 'Show the clickable file path badge in the header',
  popup_show_open_file_label: 'Show open file page button',
  popup_show_open_file_desc: 'Show the button to open the standard blob page (↗)',
};

interface RawI18nApi {
  getMessage?: (messageName: string, substitutions?: string | string[]) => string;
  getUILanguage?: () => string;
}

function getExtensionI18n(): RawI18nApi | null {
  const g = globalThis as unknown as {
    browser?: { i18n?: RawI18nApi };
    chrome?: { i18n?: RawI18nApi };
  };
  if (g.browser?.i18n?.getMessage) return g.browser.i18n;
  if (g.chrome?.i18n?.getMessage) return g.chrome.i18n;
  return null;
}

function isMessageKey(value: string): value is MessageKey {
  return Object.prototype.hasOwnProperty.call(DEFAULT_MESSAGES, value);
}

export function getUILanguage(): string {
  const i18n = getExtensionI18n();
  const extLang = i18n?.getUILanguage?.();
  if (extLang && extLang.trim().length > 0) {
    return extLang;
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en';
}

export function getMessage(key: MessageKey, substitutions?: string | string[]): string {
  const i18n = getExtensionI18n();
  try {
    const localized = i18n?.getMessage?.(key, substitutions);
    if (localized && localized.length > 0) {
      return localized;
    }
  } catch {
    // Fall back to default English message
  }
  return DEFAULT_MESSAGES[key];
}

export function applyI18n(root: Document | HTMLElement = document): void {
  if ('documentElement' in root && root.documentElement) {
    root.documentElement.lang = getUILanguage();
  }

  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = el.getAttribute('data-i18n');
    if (key && isMessageKey(key)) {
      el.textContent = getMessage(key);
    }
  }

  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-aria-label]')) {
    const key = el.getAttribute('data-i18n-aria-label');
    if (key && isMessageKey(key)) {
      el.setAttribute('aria-label', getMessage(key));
    }
  }

  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    const key = el.getAttribute('data-i18n-title');
    if (key && isMessageKey(key)) {
      el.title = getMessage(key);
    }
  }
}
