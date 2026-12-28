import { createFileRoute, redirect } from '@tanstack/react-router'
import { servicePath } from '#/content/connected-services'

// `/trakt`, from before the screen of all the services (#4196).
export const Route = createFileRoute('/trakt')({
  beforeLoad: () => {
    throw redirect({
      href: servicePath('trakt'),
      statusCode: 301,
    })
  },
})
