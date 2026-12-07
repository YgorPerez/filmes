import { BLOCKED_PATH } from '#/content/moderation-form'
import { LinkList } from './ds/link-list'
import { MODERATION } from './moderation.copy'

/** Bloqueados, in Meu gosto's Conta tab: a link to the screen under Amigos
 * (#604, #993), with how many she blocks; null `count` when the engine
 * could not say. */
export function BlockedPeople({ count }: { count: number | null }) {
  const { blocked } = MODERATION
  return (
    <LinkList
      items={[
        {
          href: BLOCKED_PATH,
          label: blocked.title,
          hint: count === null ? undefined : blocked.count(count),
        },
      ]}
    />
  )
}
