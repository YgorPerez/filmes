import { oneOf, within } from './form-fields'

// A Pessoa's page and Meu gosto: what it reads from its query. The route's `validateSearch` reads this, so it loads on every page
// (AGENTS.md, "Peso do JavaScript"): keep forms, their parsers and server functions out of here.

/** What is wrong with one field of a form, for the page to mark it before the post (#268): `required`, empty; `id`, not a
 * tt… or Q…; `film`, not a tt…; `rating`, off the scale; `target`, a Veto with neither an id nor a tag group; `both`, a Veto
 * with both; `reaction`, a reaction with no target to react to; `unpicked`, a name typed in the target's search and no
 * result picked (#447). */
export type FieldProblem = {
  field: string
  problem:
    | 'required'
    | 'id'
    | 'film'
    | 'rating'
    | 'target'
    | 'reaction'
    | 'both'
    | 'unpicked'
}

const PROBLEM_KINDS = [
  'required',
  'id',
  'film',
  'rating',
  'target',
  'reaction',
  'both',
  'unpicked',
] as const

/** `?campo=` read back; undefined when it is not one. */
export function readProblemParam(value: unknown): FieldProblem | undefined {
  if (typeof value !== 'string') return undefined
  const [name, problem] = value.split(':')
  const kind = oneOf(PROBLEM_KINDS, problem)
  return name && /^[a-z]+$/.test(name) && kind
    ? { field: name, problem: kind }
    : undefined
}

/** What happened, in `?feito=`. */
const PERSON_NOTICES = [
  // A new item went into her file.
  'gravado',
  // It was there already: nothing changed.
  'igual',
  'removido',
  // Corrected in place (#330).
  'editado',
  // An open question skipped once more, still on the list.
  'pulada',
  // Skipped twice: it left the list.
  'saiu',
  // Answered: a Declarado, and the question left the list.
  'respondida',
  // A new Pessoa, from the form of `/pessoas`.
  'criada',
  // She is a Dono now, or no longer (#166).
  'acesso-dado',
  'acesso-tirado',
  // She was taken out (#273): the answer goes to `/pessoas`.
  'removida',
  // A Conta no longer keeps her (#518).
  'cuidador-tirado',
] as const

export type PersonNotice = (typeof PERSON_NOTICES)[number]

/** Why not, in `?erro=`. */
const PERSON_REFUSALS = [
  // The id is not in the Catalog.
  'alvo',
  // A field is missing or holds what the action does not take.
  'pedido',
  // The item is not in her file any more (removed in another tab).
  'item',
  // An edit that would make it equal to another item of her file (#330).
  'repetido',
  // Access: no e-mail, or one that is not an address.
  'email',
  // Access: another Pessoa has that e-mail.
  'email-usado',
  // Access: she is a Dono already.
  'ja-dono',
  // Access: the logged-in Dono taking her own away.
  'proprio-acesso',
  // Her name (#926): another Pessoa goes by it, it is too long, or it is "dono".
  'nome-usado',
  'nome-longo',
  'nome-reservado',
  // A child's birth year (#1116) that gives no age of 0 to 17 today.
  'nascimento',
  // Taking her out (#273): she is a Dono, an import holds her history, or a Session lists her.
  'e-dono',
  'tem-import',
  'em-sessao',
  // The IMDb or Letterboxd CSV did not come (`platform/imports.ts`): the engine failed.
  'exportar',
  // "Baixar meus dados" did not come (`platform/imports.ts`): no Conta yet, or the engine failed.
  'meus-dados',
  // The engine cannot run here, or failed in a way that passes: the reason is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is in the log.
  'falha',
] as const

export type PersonRefusal = (typeof PERSON_REFUSALS)[number]

const isPersonNotice = within(PERSON_NOTICES)

export const isPersonRefusal = within(PERSON_REFUSALS)

/** A fato_id in the query (`vetos:3f2a…`), or undefined. */
const factIdParam = (value: unknown) =>
  typeof value === 'string' && /^[a-z_]+:[\w-]+$/.test(value)
    ? value
    : undefined

/** The query of a Pessoa's page and Meu gosto: what the last form did (`feito`, `erro`), where (`em`) and, refused, the
 * field it was (`campo`); after an edit, the item it saved (`item`). */
export const personSearch = (search: Record<string, unknown>) => ({
  feito: isPersonNotice(search.feito) ? search.feito : undefined,
  erro: isPersonRefusal(search.erro) ? search.erro : undefined,
  em:
    typeof search.em === 'string' && /^[a-z-]+$/.test(search.em)
      ? search.em
      : undefined,
  // Kept as the text it came as: the router writes the query back from what this gives. `readProblemParam` reads it.
  campo:
    readProblemParam(search.campo) === undefined
      ? undefined
      : (search.campo as string),
  // The item an edit just saved (#330): its fato_id, marked on the page.
  item: factIdParam(search.item),
})

/** What the Guia de início's name form did (#926), back home with `em=nome`; nothing for any other query of the home. */
export const nameSearch = (search: Record<string, unknown>) => {
  if (search.em !== 'nome') return {}
  const { feito, erro, campo } = personSearch(search)
  return { em: 'nome' as const, feito, erro, campo }
}
