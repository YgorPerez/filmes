import { createFileRoute, redirect } from '@tanstack/react-router'
import { loginBack } from '#/content/login-back'
import { isLoginRefusal } from '#/content/login-refusal'
import { Login } from '#/ui/login'

export const Route = createFileRoute('/entrar')({
  validateSearch: (search) => ({
    recusa: isLoginRefusal(search.recusa) ? search.recusa : undefined,
    // After "Excluir minha conta" (#606, `ACCOUNT_DELETED`).
    conta: search.conta === 'excluida' ? ('excluida' as const) : undefined,
    // The title's page the login comes back to (#1175).
    voltar: loginBack(search.voltar),
  }),
  // A Dono already logged in has nothing to do here: she goes on to the
  // page she came for.
  beforeLoad: ({ context, search }) => {
    if (context.owner)
      throw search.voltar
        ? redirect({ href: search.voltar })
        : redirect({ to: '/' })
  },
  component: LoginPage,
})

function LoginPage() {
  const { recusa, conta, voltar } = Route.useSearch()
  return <Login refusal={recusa} deleted={conta === 'excluida'} back={voltar} />
}
