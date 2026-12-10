// The words of the chosen film on a closed Cartaz (#264): what each
// Presente was predicted to give beside how she received it, both on the
// 1 to 10 scale of the Já vi (#272).

import type { BillboardReaction } from '@filmes/engine'
import { chosenTitle } from './billboard.copy'
import { ratingText } from './ds/nota'

export const CHOSEN = {
  /** "Filme escolhido", or "Série escolhida" in a show Sessão (#804). */
  title: chosenTitle,
  /** The chosen film without a card: "Curta da Madrugada (2010)". */
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  predicted: (rating: string) => `previsto ${rating}`,
  /** Her Nota on the Já vi's scale, said with it (#272). */
  rating: (rating: string) => `deu ${ratingText(rating)}`,
  reaction: { liked: 'gostou', neutral: 'neutro', disliked: 'não gostou' },
  /** Her comment in the Feedback, quoted (#272). */
  comment: (text: string) => `“${text}”`,
  /** The Presentes with no Reação, in one muted line (#272). */
  noReaction: (names: string) => `${names}: sem reação`,
  line: (name: string, parts: readonly string[]) =>
    `${name}: ${parts.join(' · ')}`,
  /** One Presente's line: her name, then what was predicted and what
   * came ("Bruno: previsto 8,3 · deu 6 de 10"). The Cartaz and the home's
   * last Sessão say it the same (#1459). */
  reactionLine: (name: string, reaction: BillboardReaction): string =>
    CHOSEN.line(
      name,
      [
        reaction.predicted !== null && CHOSEN.predicted(reaction.predicted),
        reaction.rating !== null && CHOSEN.rating(reaction.rating),
        reaction.reaction !== null && CHOSEN.reaction[reaction.reaction],
      ].filter((part): part is string => typeof part === 'string'),
    ),
} as const
