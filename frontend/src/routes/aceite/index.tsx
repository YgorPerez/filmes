import { createFileRoute, redirect } from '@tanstack/react-router'
import { readConsentStep } from '#/content/consent'
import { loginBack } from '#/content/paths'
import { ConsentStep } from '#/ui/consent-step'

// The sign-up step (#2534): a Conta declares she is 18 or older and accepts
// the Termos de Uso and the Política de Privacidade before the app is hers.
// The server sends every page here until she does (`consentGate`). Outside
// the app shell: nothing of it is hers yet.
export const Route = createFileRoute('/aceite/')({
  validateSearch: (search) => ({
    voltar: loginBack(search.voltar),
    recusa: search.recusa === 'faltou' ? ('faltou' as const) : undefined,
  }),
  // A Dono who gave the step has nothing to do here.
  beforeLoad: ({ context, search }) => {
    if (context.owner)
      throw search.voltar
        ? redirect({ href: search.voltar })
        : redirect({ to: '/' })
  },
  loader: async () => {
    const step = await readConsentStep()
    if (!step)
      throw redirect({
        to: '/entrar',
        search: { recusa: undefined, conta: undefined, voltar: undefined },
      })
    return step
  },
  component: ConsentRoute,
})

function ConsentRoute() {
  const { voltar, recusa } = Route.useSearch()
  return (
    <ConsentStep
      step={Route.useLoaderData()}
      back={voltar}
      refused={recusa === 'faltou'}
    />
  )
}
