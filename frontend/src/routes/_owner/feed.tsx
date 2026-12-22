import { createFileRoute } from '@tanstack/react-router'
import { moved, MOVED_TO } from '#/content/paths'

// The Feed (#599) is Amigos' Seguindo tab (#1456, #2833); the old path redirects, with the people search it carried.
export const Route = createFileRoute('/_owner/feed')({
  beforeLoad: ({ location }) => moved(MOVED_TO.feed, location.searchStr),
})
