// What Sobre o Finder says on the site, the phone and the TV (#2945).

export const ABOUT = {
  title: 'Sobre o Finder',
  version: (name: string | number) => `Versão ${name}`,
  /** Which build this is, to tell whoever helps her. */
  build: (id: string) => `Código para suporte: ${id}`,
  check: 'Verificar',
  update: 'Atualizar',
  news: 'Novidades',
  legal: 'Termos e créditos',
} as const

/** The three pages of text, on the site's paths. */
export const LEGAL_PAGES = [
  { path: '/termos', label: 'Termos de uso' },
  { path: '/privacidade', label: 'Política de privacidade' },
  { path: '/creditos', label: 'Créditos das fontes' },
] as const

export type UpdateState =
  | 'checking'
  | 'current'
  /** Found, and still on its way. */
  | 'preparing'
  | 'ready'
  | 'failed'

export const UPDATE_STATE: Readonly<Record<UpdateState, string>> = {
  checking: 'Verificando…',
  current: 'Em dia',
  preparing: 'Preparando a atualização…',
  ready: 'Atualização pronta',
  failed: 'Não foi possível verificar',
}

/** Why an update that is ready cannot start now. */
export const UPDATE_BLOCKED =
  'Conclua as alterações, a sincronização, a reprodução ou a transmissão antes de atualizar.'
