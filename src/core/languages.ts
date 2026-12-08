import { trimSlashes } from './resolver.js';

export interface LanguageInfo {
  /** Normalized canonical code, e.g. "ja", "zh-cn", "pt-br" */
  code: string;
  /** Uppercase display code for tabs, e.g. "JA", "ZH-CN" */
  displayCode: string;
  /** Native language name, e.g. "日本語", "简体中文" */
  nativeName: string;
  /** English name, e.g. "Japanese" */
  englishName: string;
}

interface LanguageDefinition extends LanguageInfo {
  aliases: string[];
  labelAliases: string[];
}

const LANGUAGE_DEFINITIONS: readonly LanguageDefinition[] = [
  {
    code: 'ja',
    displayCode: 'JA',
    nativeName: '日本語',
    englishName: 'Japanese',
    aliases: ['jp', 'jpn', 'ja-jp'],
    labelAliases: ['日本語', 'japanese'],
  },
  {
    code: 'zh-cn',
    displayCode: 'ZH-CN',
    nativeName: '简体中文',
    englishName: 'Simplified Chinese',
    aliases: ['zh', 'cn', 'chs', 'zh-hans', 'zh-sg'],
    labelAliases: ['简体中文', '中文', '简体', '中国語', 'simplified chinese', 'chinese', '中文(简体)', '中文（简体）'],
  },
  {
    code: 'zh-tw',
    displayCode: 'ZH-TW',
    nativeName: '繁體中文',
    englishName: 'Traditional Chinese',
    aliases: ['tw', 'cht', 'zh-hant', 'zh-hk', 'zh-mo'],
    labelAliases: ['繁體中文', '繁体中文', '正體中文', '繁體', 'traditional chinese', '中文(繁體)', '中文（繁體）'],
  },
  {
    code: 'ko',
    displayCode: 'KO',
    nativeName: '한국어',
    englishName: 'Korean',
    aliases: ['kr', 'kor', 'ko-kr'],
    labelAliases: ['한국어', '조선말', 'korean'],
  },
  {
    code: 'en',
    displayCode: 'EN',
    nativeName: 'English',
    englishName: 'English',
    aliases: ['eng', 'en-us', 'en-gb'],
    labelAliases: ['english'],
  },
  {
    code: 'es',
    displayCode: 'ES',
    nativeName: 'Español',
    englishName: 'Spanish',
    aliases: ['esp', 'spa', 'es-es', 'es-419', 'es-mx'],
    labelAliases: ['español', 'espanol', 'castellano', 'spanish'],
  },
  {
    code: 'fr',
    displayCode: 'FR',
    nativeName: 'Français',
    englishName: 'French',
    aliases: ['fra', 'fre', 'fr-fr', 'fr-ca'],
    labelAliases: ['français', 'francais', 'french'],
  },
  {
    code: 'de',
    displayCode: 'DE',
    nativeName: 'Deutsch',
    englishName: 'German',
    aliases: ['deu', 'ger', 'de-de'],
    labelAliases: ['deutsch', 'german'],
  },
  {
    code: 'pt-br',
    displayCode: 'PT-BR',
    nativeName: 'Português (BR)',
    englishName: 'Portuguese (Brazil)',
    aliases: ['br', 'ptbr'],
    labelAliases: [
      'português (brasil)',
      'portugues (brasil)',
      'português brasileiro',
      'português-br',
      'brazilian portuguese',
    ],
  },
  {
    code: 'pt',
    displayCode: 'PT',
    nativeName: 'Português',
    englishName: 'Portuguese',
    aliases: ['por', 'pt-pt'],
    labelAliases: ['português', 'portugues', 'portuguese'],
  },
  {
    code: 'ru',
    displayCode: 'RU',
    nativeName: 'Русский',
    englishName: 'Russian',
    aliases: ['rus', 'ru-ru'],
    labelAliases: ['русский', 'russian'],
  },
  {
    code: 'it',
    displayCode: 'IT',
    nativeName: 'Italiano',
    englishName: 'Italian',
    aliases: ['ita', 'it-it'],
    labelAliases: ['italiano', 'italian'],
  },
  {
    code: 'vi',
    displayCode: 'VI',
    nativeName: 'Tiếng Việt',
    englishName: 'Vietnamese',
    aliases: ['vie', 'vn', 'vi-vn'],
    labelAliases: ['tiếng việt', 'tieng viet', 'vietnamese'],
  },
  {
    code: 'th',
    displayCode: 'TH',
    nativeName: 'ไทย',
    englishName: 'Thai',
    aliases: ['tha', 'th-th'],
    labelAliases: ['ไทย', 'ภาษาไทย', 'thai'],
  },
  {
    code: 'id',
    displayCode: 'ID',
    nativeName: 'Bahasa Indonesia',
    englishName: 'Indonesian',
    aliases: ['ind', 'id-id'],
    labelAliases: ['bahasa indonesia', 'indonesian'],
  },
  {
    code: 'tr',
    displayCode: 'TR',
    nativeName: 'Türkçe',
    englishName: 'Turkish',
    aliases: ['tur', 'tr-tr'],
    labelAliases: ['türkçe', 'turkce', 'turkish'],
  },
  {
    code: 'pl',
    displayCode: 'PL',
    nativeName: 'Polski',
    englishName: 'Polish',
    aliases: ['pol', 'pl-pl'],
    labelAliases: ['polski', 'polish'],
  },
  {
    code: 'nl',
    displayCode: 'NL',
    nativeName: 'Nederlands',
    englishName: 'Dutch',
    aliases: ['nld', 'dut', 'nl-nl'],
    labelAliases: ['nederlands', 'dutch'],
  },
  {
    code: 'ar',
    displayCode: 'AR',
    nativeName: 'العربية',
    englishName: 'Arabic',
    aliases: ['ara', 'ar-sa'],
    labelAliases: ['العربية', 'عربي', 'arabic'],
  },
  {
    code: 'hi',
    displayCode: 'HI',
    nativeName: 'हिन्दी',
    englishName: 'Hindi',
    aliases: ['hin', 'hi-in'],
    labelAliases: ['हिन्दी', 'हिंदी', 'hindi'],
  },
  {
    code: 'uk',
    displayCode: 'UK',
    nativeName: 'Українська',
    englishName: 'Ukrainian',
    aliases: ['ukr', 'ua', 'uk-ua'],
    labelAliases: ['українська', 'ukrainian'],
  },
  {
    code: 'cs',
    displayCode: 'CS',
    nativeName: 'Čeština',
    englishName: 'Czech',
    aliases: ['ces', 'cze', 'cz', 'cs-cz'],
    labelAliases: ['čeština', 'cestina', 'czech'],
  },
  {
    code: 'sv',
    displayCode: 'SV',
    nativeName: 'Svenska',
    englishName: 'Swedish',
    aliases: ['swe', 'se', 'sv-se'],
    labelAliases: ['svenska', 'swedish'],
  },
  {
    code: 'da',
    displayCode: 'DA',
    nativeName: 'Dansk',
    englishName: 'Danish',
    aliases: ['dan', 'dk', 'da-dk'],
    labelAliases: ['dansk', 'danish'],
  },
  {
    code: 'fi',
    displayCode: 'FI',
    nativeName: 'Suomi',
    englishName: 'Finnish',
    aliases: ['fin', 'fi-fi'],
    labelAliases: ['suomi', 'finnish'],
  },
  {
    code: 'no',
    displayCode: 'NO',
    nativeName: 'Norsk',
    englishName: 'Norwegian',
    aliases: ['nor', 'nb', 'nn', 'nb-no'],
    labelAliases: ['norsk', 'norwegian'],
  },
  {
    code: 'he',
    displayCode: 'HE',
    nativeName: 'עברית',
    englishName: 'Hebrew',
    aliases: ['heb', 'iw', 'he-il'],
    labelAliases: ['עברית', 'hebrew'],
  },
  {
    code: 'el',
    displayCode: 'EL',
    nativeName: 'Ελληνικά',
    englishName: 'Greek',
    aliases: ['ell', 'gre', 'gr', 'el-gr'],
    labelAliases: ['ελληνικά', 'greek'],
  },
  {
    code: 'hu',
    displayCode: 'HU',
    nativeName: 'Magyar',
    englishName: 'Hungarian',
    aliases: ['hun', 'hu-hu'],
    labelAliases: ['magyar', 'hungarian'],
  },
  {
    code: 'ro',
    displayCode: 'RO',
    nativeName: 'Română',
    englishName: 'Romanian',
    aliases: ['ron', 'rum', 'ro-ro'],
    labelAliases: ['română', 'romana', 'romanian'],
  },
  {
    code: 'fa',
    displayCode: 'FA',
    nativeName: 'فارسی',
    englishName: 'Persian',
    aliases: ['fas', 'per', 'fa-ir'],
    labelAliases: ['فارسی', 'persian', 'farsi'],
  },
  {
    code: 'bn',
    displayCode: 'BN',
    nativeName: 'বাংলা',
    englishName: 'Bengali',
    aliases: ['ben', 'bn-bd', 'bn-in'],
    labelAliases: ['বাংলা', 'bengali'],
  },
  {
    code: 'ms',
    displayCode: 'MS',
    nativeName: 'Bahasa Melayu',
    englishName: 'Malay',
    aliases: ['msa', 'may', 'ms-my'],
    labelAliases: ['bahasa melayu', 'malay'],
  },
  {
    code: 'tl',
    displayCode: 'TL',
    nativeName: 'Tagalog',
    englishName: 'Tagalog',
    aliases: ['fil', 'tl-ph'],
    labelAliases: ['tagalog', 'filipino'],
  },
];

const CODE_LOOKUP = new Map<string, LanguageInfo>();
const LABEL_LOOKUP = new Map<string, LanguageInfo>();

for (const def of LANGUAGE_DEFINITIONS) {
  const info: LanguageInfo = {
    code: def.code,
    displayCode: def.displayCode,
    nativeName: def.nativeName,
    englishName: def.englishName,
  };
  CODE_LOOKUP.set(def.code, info);
  for (const alias of def.aliases) {
    CODE_LOOKUP.set(alias.toLowerCase(), info);
  }
  for (const label of def.labelAliases) {
    LABEL_LOOKUP.set(label.toLowerCase(), info);
    CODE_LOOKUP.set(label.toLowerCase(), info);
  }
}

/**
 * Normalizes a raw language token (e.g. "ja", "JA_JP", "zh_CN", "jp", "日本語")
 * to canonical LanguageInfo, or null if not recognized.
 */
export function resolveLanguageCode(raw: string): LanguageInfo | null {
  const cleaned = raw.trim().toLowerCase().replace(/_/g, '-');
  if (!cleaned) return null;

  const direct = CODE_LOOKUP.get(cleaned);
  if (direct) return direct;

  // Fallback for regional BCP-47 tags like "es-ar" -> "es", "fr-be" -> "fr"
  const primary = cleaned.split('-')[0];
  if (primary && primary !== cleaned) {
    return CODE_LOOKUP.get(primary) ?? null;
  }

  return null;
}

/**
 * Resolves anchor link text like "日本語", "🇯🇵 日本語", "[Japanese]", "简体中文"
 * to canonical LanguageInfo if the text clearly names a language.
 */
export function resolveLanguageFromAnchorText(text: string): LanguageInfo | null {
  // Strip emoji flags, brackets, badges, and excess punctuation
  const stripped = text
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/^[\s[\]()|•·\-:]+|[\s[\]()|•·\-:]+$/g, '')
    .trim()
    .toLowerCase();

  if (!stripped || stripped.length > 32) return null;

  const exactLabel = LABEL_LOOKUP.get(stripped);
  if (exactLabel) return exactLabel;

  // Avoid matching short 2-letter codes in arbitrary link text like "go", "id", "no", "it", "ms"
  // Only allow exact label names or explicit full names in anchor text.
  return null;
}

/**
 * Extracts LanguageInfo from a README filename or relative path.
 * Matches:
 * - README.ja.md / README_zh-CN.md / README-ko.markdown / ja.README.md
 * - docs/README.ja.md
 * - (docs|i18n|locales|locale|translations|lang|languages)/<lang>/README.md
 */
export function detectLanguageFromPath(repoRelativePath: string): LanguageInfo | null {
  const normalized = trimSlashes(repoRelativePath);
  if (!normalized) return null;

  const segments = normalized.split('/');
  const filename = segments[segments.length - 1] ?? '';

  // Pattern 1: README.<lang>.md / README_<lang>.md / README-<lang>.md
  const suffixMatch = /^readme[._-]([a-zA-Z]{2,8}(?:[._-][a-zA-Z0-9]{2,8})?)\.(?:md|markdown)$/i.exec(
    filename,
  );
  if (suffixMatch?.[1]) {
    return resolveLanguageCode(suffixMatch[1]);
  }

  // Pattern 2: <lang>.README.md / <lang>_README.md
  const prefixMatch = /^([a-zA-Z]{2,8}(?:[._-][a-zA-Z0-9]{2,8})?)[._-]readme\.(?:md|markdown)$/i.exec(
    filename,
  );
  if (prefixMatch?.[1]) {
    return resolveLanguageCode(prefixMatch[1]);
  }

  // Pattern 3: i18n/<lang>/README.md or docs/<lang>/README.md or <lang>/README.md
  if (/^readme\.(?:md|markdown)$/i.test(filename) && segments.length >= 2) {
    const parentDir = segments[segments.length - 2] ?? '';
    const grandParentDir = segments.length >= 3 ? (segments[segments.length - 3] ?? '') : '';
    const i18nContainers = /^(?:docs?|documentation|i18n|locales?|translations?|langs?|languages?)$/i;

    if (segments.length === 2 || i18nContainers.test(grandParentDir)) {
      return resolveLanguageCode(parentDir);
    }
  }

  return null;
}

export function formatTabLabel(lang: LanguageInfo): string {
  return `README (${lang.displayCode})`;
}

export function formatDropdownLabel(lang: LanguageInfo): string {
  return `README (${lang.displayCode}) — ${lang.nativeName}`;
}

export function deriveDefaultPreferredLanguages(navigatorLanguages?: readonly string[]): string[] {
  const langs =
    navigatorLanguages ??
    (typeof navigator !== 'undefined' && Array.isArray(navigator.languages)
      ? navigator.languages
      : typeof navigator !== 'undefined' && navigator.language
        ? [navigator.language]
        : ['ja']);

  const result: string[] = [];
  for (const raw of langs) {
    const resolved = resolveLanguageCode(raw);
    if (resolved && !result.includes(resolved.code)) {
      result.push(resolved.code);
    }
  }

  return result.length > 0 ? result : ['ja'];
}

export function getAllSupportedLanguages(): readonly LanguageInfo[] {
  return LANGUAGE_DEFINITIONS.map(({ code, displayCode, nativeName, englishName }) => ({
    code,
    displayCode,
    nativeName,
    englishName,
  }));
}
