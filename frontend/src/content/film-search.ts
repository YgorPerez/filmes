import { within } from './form-fields'

// The film page: what it reads from its query. The route's `validateSearch` reads this, so it loads on every page
// (docs/agents/frontend.md): keep forms, their parsers and server functions out of here.

/** What happened, in `?feito=`. */
const FILM_NOTICES = [
  'nota',
  'vetado',
  'veto-removido',
  'declarado',
  // The day, the text or "só eu" of her watch changed (#1742).
  'vez',
  // On her Lista do Finder, or off it (#970).
  'na-lista',
  'fora-da-lista',
  // Pausado, Larguei, or neither any more (#4190).
  'sem-fillers',
  'com-fillers',
  'pausada',
  'largada',
  'retomada',
  // It was there already: nothing changed.
  'igual',
  // Não vi (#2029): the film is not seen any more, with "Desfazer" for a while; and back after it.
  'nao-vi',
  'desfeito',
] as const

export type FilmNotice = (typeof FILM_NOTICES)[number]

/** Why not, in `?erro=`. */
const FILM_REFUSALS = [
  // A field is missing or holds what the page does not send.
  'pedido',
  // The Veto is not in her file any more (removed in another tab).
  'item',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
  // Não vi (#2029): a Já visto came from an import or a Sessão; "Desfazer" came after its 10 seconds.
  'visto-fora',
  'expirou',
] as const

export type FilmRefusal = (typeof FILM_REFUSALS)[number]

const isFilmNotice = within(FILM_NOTICES)

const isFilmRefusal = within(FILM_REFUSALS)

/** The film page's query: what the last form did, or why not. */
export const filmSearch = (search: Record<string, unknown>) => ({
  feito: isFilmNotice(search.feito) ? search.feito : undefined,
  erro: isFilmRefusal(search.erro) ? search.erro : undefined,
  // Não vi's due time (epoch ms): the server's hold, which "Desfazer" counts down to (#2029).
  ate:
    search.feito === 'nao-vi' &&
    Number.isSafeInteger(Number(search.ate)) &&
    Number(search.ate) > 0
      ? Number(search.ate)
      : undefined,
})
