import { Effect } from 'effect'
import { DataStore, isDeletedSlug } from '../data/DataStore.ts'
import { isMapping, isSequence, parseMarkdown } from '../data/yaml.ts'

const FOLDER = 'households'

/** The members a Casa's document lists. It reads no more of the document
 * than that: `households/Household.ts` reads the rest, and needs the
 * Pessoas to. */
const membersOf = Effect.fnUntraced(function* (path: string) {
  const content = yield* (yield* DataStore).read(path)
  if (content === null) return []
  const { frontmatter } = yield* parseMarkdown(
    path,
    content.replace(/\r\n?/g, '\n'),
  )
  const members = isMapping(frontmatter) ? frontmatter.get('members') : null
  return isSequence(members) ? members.map(String) : []
})

/** Whether a slug is one no new Pessoa gets (#3205): a Casa keeps its
 * members by slug, and a Session its Pessoas excluídas. */
export const takenSlugs = Effect.gen(function* () {
  const paths = (yield* (yield* DataStore).list(FOLDER)).filter((path) =>
    path.endsWith('.md'),
  )
  const members = new Set((yield* Effect.forEach(paths, membersOf)).flat())
  return (slug: string) => members.has(slug) || isDeletedSlug(slug)
})
