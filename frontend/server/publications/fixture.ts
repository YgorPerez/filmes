// The public records of the seven groups of #6356, as the sources and an addon
// listed them, for the tests.
import { readFileSync } from 'node:fs'

const read = (name: string) =>
  readFileSync(
    new URL('../../../tests/fixture/publications/' + name, import.meta.url),
    'utf8',
  )

/** What each address answers: a file by the search, else an empty feed. */
const FEEDS: Record<string, string> = {
  'nyaa black clover s02e13': 'nyaa-s02e13.xml',
  'nyaa black clover s2 13': 'nyaa-s2-13.xml',
  'nyaa black clover s02e12': 'nyaa-s02e12.xml',
  'nyaa black clover s2 12': 'nyaa-s2-12.xml',
  'animetosho black clover s02e13': 'animetosho-s02e13.json',
  'animetosho black clover s02e12': 'animetosho-s02e12.json',
}

export const sourceOf = (url: string) =>
  new URL(url).hostname === 'nyaa.si' ? 'nyaa' : 'animetosho'

export const feedOf = (url: string) =>
  read(FEEDS[`${sourceOf(url)} ${new URL(url).searchParams.get('q')}`]!)

/** The seven groups' files in the answer of an addon, by their season. */
export const listingOf = (url: string) =>
  url.includes(':2:13') ? read('listing.json') : '{"streams":[]}'
