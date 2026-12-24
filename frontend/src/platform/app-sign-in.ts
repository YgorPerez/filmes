import { createElement } from 'react'
import { AppReturn, AppSignIn, type SignInHouseholds } from '#/ui/app-sign-in'
import { drawnPage } from './drawn-page'

// The pages of the app's sign-in with her Conta (#3198), which `/oauth/authorize` and `/oauth/voltar` (`owners.ts`)
// answer with. Server only.

export const appSignInPage = (
  { name, person }: { name: string; person: string },
  address: string,
  households: SignInHouseholds,
) =>
  drawnPage(
    'Entrar no app',
    createElement(AppSignIn, { name, person, address, households }),
  )

/** Where the browser shows the way back. The app claims only `SIGN_IN_RETURN` (`app.config.ts`), so Android leaves
 * this one in the browser. */
export const RETURN_PAGE = '/oauth/voltar'

/** From the address with the code to the page without it, so the code does not stay in the browser. It stays good:
 * the browser may load this behind the app that is trading it. */
export const leaveCode = (origin: string) =>
  new Response(null, {
    status: 303,
    headers: {
      location: origin + RETURN_PAGE,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    },
  })

export const appReturnPage = () =>
  drawnPage('Volte ao Finder', createElement(AppReturn), {
    referrer: 'no-referrer',
  })
