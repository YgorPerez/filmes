// The small words every screen puts together, on the site, the phone and the
// TV: a count, a list of names, and what a save that failed says. A narrow
// file: the site's entry loads it.

/** The badge a child profile carries on the picker (#1957). */
export const CHILD_BADGE = 'Infantil'

/** "1.234 filmes" or "1 filme": the count as pt-BR writes it, then the word. */
export const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

/** "a, b e c" (#2029); `last` is the word before the last item ("ou" for
 * choices). */
export const listed = (items: readonly string[], last: 'e' | 'ou' = 'e') =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ${last} ${items.at(-1)}`

/** A name at the start of a label: "Você", not "você". */
export const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1)

/** Why a form was not saved, when it is not what she wrote. */
export const SAVE_REFUSALS = {
  indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
  falha: 'Não deu para salvar. O erro ficou registrado.',
} as const

/** "AR" of "Ana Ribeira": the first and the last word's initials. */
export const initialsOf = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const ends = words.length > 1 ? [words[0]!, words.at(-1)!] : words
  return ends.map((word) => word[0]!.toLocaleUpperCase('pt-BR')).join('')
}

/** The screen's name, apart from its words (`ask-words.ts`): Início says it
 * without loading them. */
export const ASK_TITLE = 'O que assistir?'
