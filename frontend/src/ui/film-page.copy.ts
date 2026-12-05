// The words of the film page (#472).
export const FILM_PAGE = {
  directors: 'Direção',
  writers: 'Roteiro',
  cast: 'Elenco',
  series: (name: string) => `Série: ${name}`,
  distinctions: 'Prêmios e listas',
  you: 'Você e este filme',
  rating: (value: string, date: string) => `Sua nota: ${value} de 10 · ${date}`,
  seen: (date: string) => `Você já viu · ${date}`,
  watchlist: (source: string) => `Na sua lista para ver · ${source}`,
  veto: (text: string, target: string) => `Seu Veto: “${text}” (${target})`,
  statement: (text: string) => `Você disse: “${text}”`,
  predicted: (value: string, raters: number) =>
    `Nota prevista para você: ${value} · pela nota de ${raters} ${raters === 1 ? 'pessoa' : 'pessoas'} de gosto parecido`,
  why: 'Por que você vai gostar',
  withoutFact: 'Nenhum fato seu sobre este filme ainda.',
  unavailable:
    'Esta página não abriu agora: o site teve um problema, e ele ficou registrado. Tente de novo em instantes.',
  unknown: {
    title: 'Esse filme não está na prateleira',
    lead: 'Ele não está no Catálogo, ou o endereço veio cortado.',
    home: 'Ir para o início',
  },
} as const
