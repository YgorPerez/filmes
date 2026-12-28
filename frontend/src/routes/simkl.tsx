import { createFileRoute, redirect } from '@tanstack/react-router'
import { servicePath } from '#/content/connected-services'

// `/simkl`, from before the screen of all the services (#4196).
export const Route = createFileRoute('/simkl')({
  beforeLoad: () => {
    throw redirect({
      href: servicePath('simkl'),
      statusCode: 301,
    })
  },
})
