// The names a title has in many countries (#3815), for the site's stories and
// the phone's, in the engine's order: by the first country's name.
import type { OtherTitle } from './other-titles'

const of = (
  title: string,
  countries: readonly (readonly [code: string, country: string])[],
  language: string | null = null,
): OtherTitle => ({
  title,
  countries: countries.map(([, country]) => country),
  codes: countries.map(([code]) => code),
  language,
})

export const MANY_TITLES: readonly OtherTitle[] = [
  of(
    'Der Sandleuchtturm',
    [
      ['DE', 'Alemanha'],
      ['AT', 'Áustria'],
      ['CH', 'Suíça'],
    ],
    'de',
  ),
  // Black under the words, as Japan's is white.
  of('O Farol das Areias', [['AO', 'Angola']], 'pt'),
  of('The Sand Lighthouse', [
    ['AU', 'Austrália'],
    ['CA', 'Canadá'],
    ['US', 'Estados Unidos'],
    ['IE', 'Irlanda'],
    ['XWW', 'Mundial'],
    ['NZ', 'Nova Zelândia'],
    ['GB', 'Reino Unido'],
  ]),
  of(
    'Le Phare de sable',
    [
      ['BE', 'Bélgica'],
      ['CA', 'Canadá'],
      ['FR', 'França'],
      ['CH', 'Suíça'],
    ],
    'fr',
  ),
  of('Пясъчният фар', [['BG', 'Bulgária']], 'bg'),
  of('沙之灯塔', [['CN', 'China']], 'cmn'),
  of(
    'منارة الرمال (الجزء 1)',
    [
      ['EG', 'Egito'],
      ['AE', 'Emirados Árabes Unidos'],
    ],
    'ar',
  ),
  of(
    'El faro de arena: la extraordinaria historia de los últimos guardianes de la costa',
    [['ES', 'Espanha']],
    'es',
  ),
  of('रेत का प्रकाशस्तंभ', [['IN', 'Índia']], 'hi'),
  of('מגדלור החול', [['IL', 'Israel']], 'he'),
  of('砂の灯台', [['JP', 'Japão']], 'ja'),
  of(
    'Маяк из песка',
    [
      ['RU', 'Rússia'],
      ['SUHH', 'União Soviética'],
    ],
    'ru',
  ),
  of('Zandvuurtoren', []),
]
