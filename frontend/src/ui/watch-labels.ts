import { WATCH_FORM } from '@filmes/finder/watch-form'

// The words of the watch under her Nota on the film page (#1742).

export const FILM_WATCH = {
  ...WATCH_FORM,
  title: 'Quando você viu e o que achou',
  dayHint: 'dd/mm/aaaa; em branco é hoje',
  onlyMeHint:
    'Marcado, só você vê esta vez no seu Diário; sem marcar, ela aparece no seu Perfil.',
} as const
