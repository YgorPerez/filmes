import type { LinkWeightPreview } from '@filmes/engine'

const film = (
  position: number,
  id: string,
  title: string,
  change: 'in' | 'out' | null = null,
) => ({ position, id, title, year: 2014, change })

/** Bruno's top 5 with the cast at "Não conta": Voo Noturno leaves. */
export const CAST_NONE: LinkWeightPreview = {
  person: 'bruno',
  link: 'cast',
  from: 0.5,
  weight: 0,
  now: [
    film(1, 'tt0000101', 'As Horas Lentas'),
    film(2, 'tt0000102', 'Sal e Ferrugem'),
    film(3, 'tt0000103', 'Noite de Estreia'),
    film(4, 'tt0001902', 'Voo Noturno', 'out'),
    film(5, 'tt0000105', 'Vento Norte'),
  ],
  after: [
    film(1, 'tt0000101', 'As Horas Lentas'),
    film(2, 'tt0000102', 'Sal e Ferrugem'),
    film(3, 'tt0000103', 'Noite de Estreia'),
    film(4, 'tt0000105', 'Vento Norte'),
    film(5, 'tt0000106', 'A Casa das Marés', 'in'),
  ],
}

/** A weight that moves nothing. */
export const NO_CHANGE: LinkWeightPreview = {
  ...CAST_NONE,
  weight: 0.75,
  now: CAST_NONE.after.map((f) => ({ ...f, change: null })),
  after: CAST_NONE.after.map((f) => ({ ...f, change: null })),
}
