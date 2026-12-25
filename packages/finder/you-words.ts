// Você and Ajustes (#2972, map #2937): the rows the site, the phone and the
// TV show, in one order. A host draws the ones it has a page for.

export const YOU_ROWS = [
  { id: 'taste', label: 'Meu gosto' },
  { id: 'history', label: 'Diário' },
  { id: 'lists', label: 'Listas' },
  { id: 'stats', label: 'Estatísticas' },
  { id: 'household', label: 'Casa' },
  /** The phone's: the site and the TV read no QR (#3038). */
  { id: 'scan', label: 'Ler QR' },
  /** The app's: the site keeps nothing on the device. */
  { id: 'downloads', label: 'Downloads' },
  { id: 'settings', label: 'Ajustes' },
  { id: 'about', label: 'Sobre o Finder' },
  /** The app's: the site has it at the foot of every page (#2931). */
  { id: 'report', label: 'Relatar problema' },
] as const

export const SETTINGS_ROWS = [
  /** Her Avatar, her PIN and the theme (#2961). */
  { id: 'profile', label: 'Meu perfil' },
  { id: 'playback', label: 'Reprodução' },
  /** The app's: the site has no device of its own to set. */
  { id: 'device', label: 'Este aparelho' },
  { id: 'notifications', label: 'Avisos' },
  { id: 'account', label: 'Conta' },
  /** The app's page (#2930); on the site, the switch in Conta. */
  { id: 'reports', label: 'Relatórios de falha' },
  { id: 'data', label: 'Dados' },
  /** The TV's: elsewhere Importar opens from Meu gosto or Conta. */
  { id: 'import', label: 'Importar histórico' },
  /** The TV's; not Conectar celular, which is a row of Você (#3424). */
  { id: 'site', label: 'Site no celular' },
  { id: 'operations', label: 'Operações' },
] as const

export type YouRow = (typeof YOU_ROWS)[number]['id']
export type SettingsRow = (typeof SETTINGS_ROWS)[number]['id']

/** Whether a row stands in Ajustes, where coming back from it lands. */
export const inSettings = (row: string | undefined): row is SettingsRow =>
  SETTINGS_ROWS.some(({ id }) => id === row)

/** Her follows, from Amigos. */
export const FOLLOW_ROWS = {
  following: 'Quem você segue',
  followers: 'Quem segue você',
} as const
