import { createFileRoute, redirect } from '@tanstack/react-router'
import { loginBack, isLoginRefusal, signInPath } from '#/content/paths'
import { linkPreview } from '#/ui/link-preview'
import { Login } from '#/ui/login'

/** The film or series id `voltar` comes back to, for its card (#1995). */
const TITLE_BACK = /^\/(?:filme|serie)\/(tt\d+)$/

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
  loaderDeps: ({ search }) => ({ voltar: search.voltar }),
  // A login that comes back to a film or a series shows that title's link
  // preview (#1995), read as a visitor; the module loads only then, so the
  // entry chunk stays small.
  loader: async ({ deps: { voltar } }) => {
    const id = voltar?.match(TITLE_BACK)?.[1]
    if (id === undefined) return { preview: null }
    const { readTitlePreview } = await import('#/content/film-page')
    return { preview: await readTitlePreview({ data: id }) }
  },
  head: ({ match, loaderData }) => {
    const voltar = match.search.voltar
    return {
      meta:
        loaderData?.preview && voltar
          ? [
              ...linkPreview({
                origin: match.context.origin,
                path: signInPath(voltar),
                ...loaderData.preview,
              }),
            ]
          : [],
    }
  },
  component: LoginPage,
})

function LoginPage() {
  const { recusa, conta, voltar } = Route.useSearch()
  return <Login refusal={recusa} deleted={conta === 'excluida'} back={voltar} />
}
