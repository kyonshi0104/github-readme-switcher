import { getAllSupportedLanguages, resolveLanguageCode } from '../../core/languages.js';
import { applyI18n, getMessage } from '../../platform/i18n.js';
import { type ExtensionSettings, loadSettings, saveSettings } from '../../platform/storage.js';

const autoSwitchInput = document.getElementById('auto-switch') as HTMLInputElement;
const langListEl = document.getElementById('lang-list') as HTMLUListElement;
const langSelectEl = document.getElementById('lang-select') as HTMLSelectElement;
const langAddBtn = document.getElementById('lang-add-btn') as HTMLButtonElement;
const maxDirectTabsSelect = document.getElementById('max-direct-tabs') as HTMLSelectElement;
const showCopyPathInput = document.getElementById('show-copy-path') as HTMLInputElement;
const showOpenFileInput = document.getElementById('show-open-file') as HTMLInputElement;
const saveStatusEl = document.getElementById('save-status') as HTMLSpanElement;

let currentSettings: ExtensionSettings;
let statusTimer: ReturnType<typeof setTimeout> | null = null;

function flashSaved(): void {
  saveStatusEl.hidden = false;
  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    saveStatusEl.hidden = true;
  }, 1400);
}

function renderLanguageOptions(): void {
  const supported = getAllSupportedLanguages();
  const activeSet = new Set(currentSettings.preferredLanguages);

  langSelectEl.replaceChildren();
  for (const lang of supported) {
    if (activeSet.has(lang.code)) continue;
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = `${lang.displayCode} — ${lang.nativeName} (${lang.englishName})`;
    langSelectEl.appendChild(opt);
  }

  langAddBtn.disabled = langSelectEl.options.length === 0;
}

function renderPreferredList(): void {
  langListEl.replaceChildren();

  if (currentSettings.preferredLanguages.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'lang-empty';
    empty.textContent = getMessage('popup_preferred_langs_empty');
    langListEl.appendChild(empty);
    return;
  }

  currentSettings.preferredLanguages.forEach((code, idx) => {
    const info = resolveLanguageCode(code);
    const li = document.createElement('li');
    li.className = 'lang-item';

    const labelWrap = document.createElement('div');
    labelWrap.className = 'lang-item-label';

    const badge = document.createElement('span');
    badge.className = 'lang-code-badge';
    badge.textContent = info?.displayCode ?? code.toUpperCase();

    const nameSpan = document.createElement('span');
    nameSpan.textContent = info ? info.nativeName : code;

    labelWrap.appendChild(badge);
    labelWrap.appendChild(nameSpan);

    const actions = document.createElement('div');
    actions.className = 'lang-item-actions';

    const upLabel = getMessage('popup_move_up');
    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'icon-action-btn';
    upBtn.textContent = '↑';
    upBtn.title = upLabel;
    upBtn.setAttribute('aria-label', upLabel);
    upBtn.disabled = idx === 0;
    upBtn.addEventListener('click', () => {
      void moveLanguage(idx, -1);
    });

    const downLabel = getMessage('popup_move_down');
    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'icon-action-btn';
    downBtn.textContent = '↓';
    downBtn.title = downLabel;
    downBtn.setAttribute('aria-label', downLabel);
    downBtn.disabled = idx === currentSettings.preferredLanguages.length - 1;
    downBtn.addEventListener('click', () => {
      void moveLanguage(idx, 1);
    });

    const removeLabel = getMessage('popup_remove');
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'icon-action-btn';
    removeBtn.textContent = '×';
    removeBtn.title = removeLabel;
    removeBtn.setAttribute('aria-label', removeLabel);
    removeBtn.addEventListener('click', () => {
      void removeLanguage(code);
    });

    actions.appendChild(upBtn);
    actions.appendChild(downBtn);
    actions.appendChild(removeBtn);

    li.appendChild(labelWrap);
    li.appendChild(actions);
    langListEl.appendChild(li);
  });
}

function renderAll(): void {
  autoSwitchInput.checked = currentSettings.autoSwitch;
  maxDirectTabsSelect.value = String(currentSettings.maxDirectTabs);
  showCopyPathInput.checked = currentSettings.showCopyPathButton;
  showOpenFileInput.checked = currentSettings.showOpenFileButton;
  renderPreferredList();
  renderLanguageOptions();
}

async function updateSettings(patch: Partial<ExtensionSettings>): Promise<void> {
  currentSettings = await saveSettings(patch);
  renderAll();
  flashSaved();
}

async function moveLanguage(index: number, delta: -1 | 1): Promise<void> {
  const next = [...currentSettings.preferredLanguages];
  const swapIndex = index + delta;
  if (swapIndex < 0 || swapIndex >= next.length) return;
  const temp = next[index]!;
  next[index] = next[swapIndex]!;
  next[swapIndex] = temp;
  await updateSettings({ preferredLanguages: next });
}

async function removeLanguage(code: string): Promise<void> {
  const next = currentSettings.preferredLanguages.filter((c) => c !== code);
  await updateSettings({ preferredLanguages: next });
}

async function init(): Promise<void> {
  applyI18n(document);
  currentSettings = await loadSettings();
  renderAll();

  autoSwitchInput.addEventListener('change', () => {
    void updateSettings({ autoSwitch: autoSwitchInput.checked });
  });

  maxDirectTabsSelect.addEventListener('change', () => {
    void updateSettings({ maxDirectTabs: Number(maxDirectTabsSelect.value) });
  });

  showCopyPathInput.addEventListener('change', () => {
    void updateSettings({ showCopyPathButton: showCopyPathInput.checked });
  });

  showOpenFileInput.addEventListener('change', () => {
    void updateSettings({ showOpenFileButton: showOpenFileInput.checked });
  });

  langAddBtn.addEventListener('click', () => {
    const selected = langSelectEl.value;
    if (!selected) return;
    const next = [...currentSettings.preferredLanguages, selected];
    void updateSettings({ preferredLanguages: next });
  });
}

void init();
