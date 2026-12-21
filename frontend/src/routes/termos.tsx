import { createFileRoute } from '@tanstack/react-router'
import { Terms } from '#/ui/terms'

// The Termos de uso (#2533), open to anyone, logged in or not, in the light
// `OutsideShell`: the page is text, and the app shell's tabs would only
// weigh on it.
export const Route = createFileRoute('/termos')({
  component: Terms,
})
