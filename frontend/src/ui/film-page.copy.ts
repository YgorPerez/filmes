// The words of the film page (#472).
export const FILM_PAGE = {
  series: (name: string) => `Série: ${name}`,
  distinctions: 'Prêmios e listas',
  critics: 'Crítica',
  you: 'Você e este filme',
  youShow: 'Você e esta série',
  /** A show's span (#529): "2015–2022", "2015–" while it runs. */
  years: (from: number, to: number | null) => `${from}–${to ?? ''}`,
  episodeLength: (duration: string) => `episódios de ~${duration}`,
  rating: (value: string, date: string) => `Sua nota: ${value} de 10 · ${date}`,
  seen: (date: string) => `Você já viu · ${date}`,
  watchlist: (source: string) => `Na sua lista para ver · ${source}`,
  veto: (text: string, target: string) => `Seu Veto: “${text}” (${target})`,
  statement: (text: string) => `Você disse: “${text}”`,
  predicted: (value: string, raters: number) =>
    `Nota prevista para você: ${value} · pela nota de ${raters} ${raters === 1 ? 'pessoa' : 'pessoas'} de gosto parecido`,
  why: 'Por que você vai gostar',
  logDiary: 'Registrar no diário',
  withoutFact: 'Nenhum fato seu sobre este filme ainda.',
  unavailable:
    'Esta página não abriu agora: o site teve um problema, e ele ficou registrado. Tente de novo em instantes.',
  unknown: {
    title: 'Esse filme não está na prateleira',
    lead: 'Ele não está no Catálogo, ou o endereço veio cortado.',
    home: 'Ir para o início',
  },
} as const
