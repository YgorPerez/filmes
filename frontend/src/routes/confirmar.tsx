import { createFileRoute, redirect } from '@tanstack/react-router'
import { readGoogleWait } from '#/content/google-wait'
import { isConfirmRefusal } from '#/content/paths'
import { GoogleWait } from '#/ui/google-wait'

// Google again before deleting or handing over (#3203): the page says what waits on the server and sends her to Google.
// Outside the app shell, as the login: a Conta that has not given the sign-up step deletes itself from here too (#2534).
export const Route = createFileRoute('/confirmar')({
  validateSearch: (search) => ({
    recusa: isConfirmRefusal(search.recusa) ? search.recusa : undefined,
  }),
  loader: async () => {
    const { signedIn, waiting } = await readGoogleWait()
    if (!signedIn)
      throw redirect({
        to: '/entrar',
        search: { recusa: undefined, conta: undefined, voltar: undefined },
      })
    return waiting
  },
  component: GoogleWaitRoute,
})

function GoogleWaitRoute() {
  return (
    <GoogleWait
      page={Route.useLoaderData()}
      refusal={Route.useSearch().recusa}
    />
  )
}
