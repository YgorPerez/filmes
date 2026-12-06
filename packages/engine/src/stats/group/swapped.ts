// The films Trocado in a Session, and by whom: each Presente who said no
// to it in the swipe, or else the Session's Dono, whose Trocar on the
// Cartaz names nobody else. A film counts once per Session.

import { pyStrValue, pyTruthy, type YamlMapping } from '../../data/yaml.ts'
import { sessionVersions } from '../../sessions/file.ts'
import { storedVotes } from '../../sessions/votes.ts'
import { isSequence } from '../../data/yaml.ts'

export interface SessionSwap {
  readonly film: string
  readonly by: ReadonlyArray<string>
}

const swappedIds = (front: YamlMapping): Set<string> =>
  new Set(
    sessionVersions(front).flatMap((version) => {
      const swapped = version.get('swapped')
      return isSequence(swapped) ? swapped.map(pyStrValue) : []
    }),
  )

/** The Session's Trocados, each with who swapped it. */
export const sessionSwaps = (front: YamlMapping): SessionSwap[] => {
  const noes = sessionVersions(front)
    .flatMap(storedVotes)
    .filter((vote) => vote.vote === 'no')
  const owner = front.get('owner')
  const dono = pyTruthy(owner) ? [pyStrValue(owner ?? null)] : []
  return [...swappedIds(front)].map((film) => {
    const voters = [
      ...new Set(noes.filter((v) => v.film === film).map((v) => v.person)),
    ]
    return { film, by: voters.length > 0 ? voters : dono }
  })
}
