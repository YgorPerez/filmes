/** The addon's codes for each profile language, the closest first. */
const CODES: Record<string, readonly string[]> = {
  'pt-BR': ['pob', 'por'],
  en: ['eng'],
  es: ['spa', 'spn', 'ea'],
  fr: ['fre', 'fra'],
  de: ['ger', 'deu'],
  it: ['ita'],
  ja: ['jpn'],
  ko: ['kor'],
  zh: ['chi', 'zho', 'zht', 'zhe'],
  ru: ['rus'],
  hi: ['hin'],
  ar: ['ara'],
}
const TAG: Record<string, string> = { pob: 'pt-BR', por: 'pt' }

const languages = new Map(
  Object.entries(CODES).flatMap(([language, codes]) =>
    codes.map((code, rank) => [code, { language, rank }] as const),
  ),
)

export function subtitleCode(code: string) {
  const tag = languages.get(code)
  return tag && { language: TAG[code] ?? tag.language, rank: tag.rank }
}

export function subtitleLanguage(lang: string) {
  const code = lang.trim().toLowerCase().replace('_', '-')
  if (code === 'pt' || code === 'pt-pt') return 'pt'
  if (code === 'pt-br') return 'pt-BR'
  const tag = subtitleCode(code)
  if (tag) return tag.language
  return Object.hasOwn(CODES, code) ? code : undefined
}

/** Keep every name until episode validation, in display preference order. */
export function subtitleNames(...values: unknown[]) {
  return values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter(Boolean)
}
