// Já vi, mas reveria [rewatch] (#401): the Pessoa saw the film and would
// watch it again. On the Cartaz (`reveria:` in its text) and in the swipe's
// film sheet it records a Já visto with no Nota plus a specific Declarado
// of hers about the film, `já vi, mas reveria`, with no reaction
// (`sobre`): it adds nothing in favour, so no signal reads it as liking the
// film (decisão do Dono de 2026-11-28). A Pessoa file written before then
// keeps `gosta de` on that line and still reads; the text alone marks it.
//
// While that Declarado stands, her Já vistos of the film weigh nothing
// against it, and the film is neutral for her as far as the Já visto goes: the Já visto signal, "Só filmes que ninguém viu" (`unseen`),
// the Fora da Sessão Restrição and the Saída's `seen` read `SEEN_AGAINST`
// in place of `ja_vistos`. Everything else still knows she saw it (Série
// na ordem, the Watchlist, the Perguntas par a par). The film stays on the
// list, and with no Nota it is no failure in the Histórico de apostas.

import type { Statement } from './Person.ts'

/** The Declarado's text, which marks it as a Reveria. */
export const REWATCH_TEXT = 'já vi, mas reveria'

/** The Reveria of a Pessoa about `film`, from `source`. */
export const rewatchStatement = (
  film: string,
  label: string,
  source: string,
  today: string,
): Statement => ({
  date: today,
  source,
  specific: true,
  text: REWATCH_TEXT,
  reaction: null,
  target: film,
  label,
})

/** The Já vistos that weigh against the film, a FROM source in place of
 * the `ja_vistos` view: all of them but a film's the Pessoa said she would
 * rewatch. */
export const SEEN_AGAINST = `(
    SELECT * FROM ja_vistos v WHERE NOT EXISTS (
        SELECT 1 FROM declarados d
        WHERE d.pessoa = v.pessoa AND d.alvo = v.filme_id AND d.texto = '${REWATCH_TEXT}')
) AS ja_vistos`
