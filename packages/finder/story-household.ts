// The Casa's profiles and downloads the screens outside her shell read
// (#2723): the picker, Downloads and her library on this device.
import type { Download, Profile } from './client'
import { ANA } from './story-titles'

const people = (
  person: string,
  name: string,
  initial: string,
  color: number,
): Profile => ({
  ...ANA,
  person,
  name,
  avatar: { initial, color },
})

export const HOUSEHOLD: Profile[] = [
  ANA,
  people('iara', 'Iara', 'I', 1),
  { ...people('teo', 'Teo', 'T', 5), locked: true },
  {
    ...people('bia', 'Bia', 'B', 7),
    child: { age: 9, maxRating: '10' },
  },
]

/** `count` people of a Casa, from one alone to more than a line holds. */
export const householdOf = (count: number) =>
  [
    ...HOUSEHOLD,
    people('caio', 'Caio', 'C', 2),
    people('lia', 'Lia', 'L', 4),
    { ...people('rui', 'Rui', 'R', 6), locked: true },
  ].slice(0, count)

/** Names longer than a line, with a space to break at and without one. */
export const LONG_NAMES: Profile[] = [
  people('maria', 'Maria Eduarda Albuquerque', 'M', 3),
  { ...people('wan', 'Wanderlucyanderson', 'W', 1), locked: true },
  ...HOUSEHOLD.slice(2),
]

/** Ana's titles on this device: a film, one on its way, two episodes. */
export const SAVED: Download[] = [
  { id: 'tt9000101', title: 'O Farol de Areia', quality: 1080 },
  {
    id: 'tt9000601',
    title: 'Milagres de Domingo',
    quality: 720,
    progress: '42%',
  },
  {
    id: 'tt9000701:2:3',
    title: 'Vila Serena · T2:E3',
    quality: 720,
    show: 'tt9000701',
    season: 2,
    number: 3,
  },
  {
    id: 'tt9000701:2:4',
    title: 'Vila Serena · T2:E4',
    quality: 720,
    show: 'tt9000701',
    season: 2,
    number: 4,
  },
]
