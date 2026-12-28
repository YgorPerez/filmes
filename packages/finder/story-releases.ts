// A film's dates in many countries (#3812), for the site's stories and the
// phone's, in the engine's order: by type, date and country.
import type { FilmRelease } from './release-dates'

/** Each country, its code, its rating and the day it opened there, in cinemas. */
const CINEMAS: readonly (readonly [
  code: string,
  country: string,
  rating: string | null,
  date: string,
])[] = [
  ['FR', 'França', 'TP', '2012-05-02'],
  ['BE', 'Bélgica', 'KT/EA', '2012-05-09'],
  ['DE', 'Alemanha', '12', '2012-05-17'],
  ['PT', 'Portugal', 'M/12', '2012-05-24'],
  ['ES', 'Espanha', '12', '2012-06-01'],
  ['AR', 'Argentina', null, '2012-06-07'],
  ['BA', 'Bósnia e Herzegovina', null, '2012-06-14'],
  ['BR', 'Brasil', '12', '2012-06-14'],
  ['US', 'Estados Unidos', 'PG-13', '2012-06-15'],
  ['GB', 'Reino Unido', '12A', '2012-06-15'],
  ['JP', 'Japão', 'G', '2012-07-28'],
  ['VC', 'São Vicente e Granadinas', null, '2012-08-03'],
  ['ZA', 'África do Sul', '13', '2012-08-10'],
]

export const MANY_RELEASES: readonly FilmRelease[] = [
  {
    code: 'FR',
    country: 'França',
    type: 'premiere',
    date: '2012-04-20',
    rating: 'TP',
  },
  {
    code: 'US',
    country: 'Estados Unidos',
    type: 'limited',
    date: '2012-06-01',
    rating: 'PG-13',
  },
  ...CINEMAS.map(([code, country, rating, date]) => ({
    code,
    country,
    type: 'theatrical' as const,
    date,
    rating,
  })),
  {
    code: 'US',
    country: 'Estados Unidos',
    type: 'digital',
    date: '2012-09-11',
    rating: 'PG-13',
  },
  {
    code: 'DE',
    country: 'Alemanha',
    type: 'physical',
    date: '2012-10-05',
    rating: '12',
  },
  {
    code: 'GB',
    country: 'Reino Unido',
    type: 'tv',
    date: '2013-12-26',
    rating: '12A',
  },
]

const day = (
  type: FilmRelease['type'],
  date: string,
  countries: string,
): FilmRelease[] =>
  countries.split('; ').map((each) => {
    const [code, country, rating] = each.split(', ')
    return {
      code: code!,
      country: country!,
      type,
      date,
      rating: rating ?? null,
    }
  })

/** As many dates as The Fellowship of the Ring has (#4522), not its real
 * ones: dozens of countries, twenty of them on one day, and re-releases until
 * 2026. */
export const FELLOWSHIP_RELEASES: readonly FilmRelease[] = [
  ...day('premiere', '2001-12-10', 'GB, Reino Unido, PG'),
  ...day('premiere', '2001-12-13', 'US, Estados Unidos, PG-13'),
  ...day('premiere', '2001-12-19', 'HU, Hungria, 12; TR, Turquia'),
  ...day(
    'theatrical',
    '2001-12-19',
    'DE, Alemanha, 12; AT, Áustria, 10; BE, Bélgica, KT/EA; CA, Canadá, PG; DK, Dinamarca, 11; ES, Espanha, 7; US, Estados Unidos, PG-13; FI, Finlândia, K-11; FR, França, TP; GR, Grécia, K13; NL, Holanda, 12; IE, Irlanda, PG; NO, Noruega, 11; NZ, Nova Zelândia, M; GB, Reino Unido, PG; SE, Suécia, 11; CH, Suíça, 12',
  ),
  ...day('theatrical', '2001-12-21', 'PT, Portugal, M/12; MX, México, B'),
  ...day('theatrical', '2001-12-26', 'AU, Austrália, M'),
  ...day('theatrical', '2002-01-01', 'BR, Brasil, 12; AR, Argentina, +13'),
  ...day('theatrical', '2002-01-18', 'IT, Itália, T'),
  ...day('theatrical', '2002-02-07', 'RU, Rússia, 12+; UA, Ucrânia'),
  ...day('theatrical', '2002-03-02', 'JP, Japão, G'),
  ...day('theatrical', '2002-06-14', 'VC, São Vicente e Granadinas'),
  ...day('theatrical', '2021-04-16', 'CN, China'),
  ...day(
    'theatrical',
    '2026-01-16',
    'BR, Brasil, 12; US, Estados Unidos, PG-13',
  ),
  ...day('digital', '2012-06-28', 'US, Estados Unidos, PG-13'),
  ...day('physical', '2002-08-06', 'US, Estados Unidos, PG-13'),
  ...day('physical', '2002-08-14', 'BR, Brasil, 12'),
]
