// What the face in the bar is called (#3671), and the menu it opens. Apart from
// what is in that menu (`profile-menu.ts`), which loads when it opens: every
// page of the site has the face.

import { listed } from './words.ts'

type Named = { name: string }

/** Who is watching, as a sentence says them. */
export const names = (list: readonly Named[]) =>
  listed(list.map(({ name }) => name))

/** Her menu outside a Casa while her name has not come. */
const NO_NAME = 'Sua Conta'

/** What the face is called: it opens the menu. */
export const faceLabel = (viewers: readonly Named[], casa = true) => {
  if (viewers.length) return `Perfil de ${names(viewers)}, trocar perfil`
  return casa ? 'Escolher perfil' : NO_NAME
}

/** The menu's title: who watches now, by name outside a Casa. */
export const menuTitle = (viewers: readonly Named[], casa = true) => {
  if (!casa) return names(viewers) || NO_NAME
  if (!viewers.length) return 'Quem vai assistir?'
  return `${names(viewers)} ${viewers.length > 1 ? 'estão assistindo' : 'está assistindo'}`
}
