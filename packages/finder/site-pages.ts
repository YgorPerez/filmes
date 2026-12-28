// The rare admin that stays on the site (#2173, map #2146): the phone opens these pages in the browser already signed
// in, with a one-use link the native side asks for with her token; the TV shows a QR of the same page for the phone.
// The Android side (`siteLink` in PersonalAccount.kt) accepts only these paths and a QR's.

export const TASTE_PATH = '/meu-gosto'
export const REVIEW_PATH = '/voce?abrir=retrospectiva'
export const SERVICES_PATH = '/servicos'
export type SitePath =
  | '/estatisticas'
  | typeof TASTE_PATH
  | typeof REVIEW_PATH
  | '/meu-gosto/importar'
  | '/meu-gosto/levar'
  | '/casas'
  | '/meu-gosto/dados'
  | typeof SERVICES_PATH

/** One connected service on its page (#4231), where she connects it. `app`: the
 * page leads back here. */
export type ServiceSitePath = `${typeof SERVICES_PATH}?servico=${string}&app=1`
export const serviceSitePath = (service: string): ServiceSitePath =>
  `${SERVICES_PATH}?servico=${service}&app=1`

/** What the browser opens signed in as her. */
export type SignedPath = SitePath | ServiceSitePath

/** A page a Finder QR names, with its code (`finder-qr.ts`, #3038): the TV
 * sign-in and an approval. */
export type QrPath = `/tv?${string}` | `/casas/${string}`

export type SitePage = { path: SitePath; label: string; hint: string }

export const SITE_PAGES: readonly SitePage[] = [
  {
    path: '/meu-gosto/importar',
    label: 'Importar',
    hint: 'Letterboxd, Trakt, IMDb, Netflix e outros CSV.',
  },
  {
    path: '/meu-gosto/levar',
    label: 'Exportar CSV',
    hint: 'Notas, diário ou watchlist da sua Pessoa.',
  },
  {
    path: '/casas',
    label: 'Configurações da Casa',
    hint: 'Pessoas, serviços, aparelhos e o debrid.',
  },
  {
    path: '/meu-gosto/dados',
    label: 'Baixar meus dados',
    hint: 'O pacote com tudo o que é seu, e restaurar de um.',
  },
]
