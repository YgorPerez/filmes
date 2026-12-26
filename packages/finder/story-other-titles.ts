// The names a title has in many countries (#3815), for the site's stories and
// the phone's, in the engine's order: by the first country's name.
import type { OtherTitle } from './other-titles'

const of = (
  title: string,
  countries: readonly string[],
  language: string | null = null,
): OtherTitle => ({ title, countries, language })

export const MANY_TITLES: readonly OtherTitle[] = [
  of('Der Sandleuchtturm', ['Alemanha', 'Áustria', 'Suíça'], 'de'),
  of('The Sand Lighthouse', [
    'Austrália',
    'Canadá',
    'Estados Unidos',
    'Irlanda',
    'Mundial',
    'Nova Zelândia',
    'Reino Unido',
  ]),
  of('Пясъчният фар', ['Bulgária'], 'bg'),
  of('沙之灯塔', ['China'], 'cmn'),
  of('منارة الرمال (الجزء 1)', ['Egito', 'Emirados Árabes Unidos'], 'ar'),
  of(
    'El faro de arena: la extraordinaria historia de los últimos guardianes de la costa',
    ['Espanha'],
    'es',
  ),
  of('מגדלור החול', ['Israel'], 'he'),
  of('砂の灯台', ['Japão'], 'ja'),
  of('Маяк из песка', ['Rússia', 'União Soviética'], 'ru'),
  of('Zandvuurtoren', []),
]
