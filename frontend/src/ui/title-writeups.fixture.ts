// The Resenhas of a title the stories show (#3832).
import type { TitleWriteupView } from '@filmes/finder/title-page'

const writeup = (
  name: string,
  text: string,
  fields: Partial<TitleWriteupView> = {},
): TitleWriteupView => {
  const handle = name.toLowerCase()
  return {
    id: `f-${handle}`,
    target: `seen:${handle}.tt9000101`,
    person: { handle, name },
    watched: '2026-11-08',
    rating: 8,
    rewatched: false,
    text,
    spoiler: false,
    counts: { hearts: 0, comments: 0, hearted: false },
    ...fields,
  }
}

export const IARA = writeup('Iara', 'A luz apaga na hora certa.', {
  rating: 9,
  rewatched: true,
  counts: { hearts: 3, comments: 1, hearted: true },
})
export const CAIO = writeup('Caio', 'O faroleiro nunca existiu.', {
  spoiler: true,
  watched: null,
  rating: null,
})
export const LONG = writeup(
  'Dora',
  'Vi com o som alto e a sala escura, como pede. O começo demora, e é de propósito: a ilha só faz sentido depois que você também se cansa dela.\n\nA partir da tempestade o filme é outro. A câmera quase não se mexe, e o mar faz o resto. Saí querendo rever a primeira cena, que agora parece outra, e com vontade de discutir o final com alguém que não tenha dormido no meio.',
)
const REST = ['Elis', 'Gil', 'Lia'].map((name) =>
  writeup(name, `O que ${name} achou da ilha.`),
)
export const ALL = [IARA, CAIO, LONG, ...REST]
