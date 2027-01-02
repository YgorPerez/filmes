import { createFileRoute, redirect } from '@tanstack/react-router'
import { loginBack, isLoginRefusal, signInPath } from '#/content/paths'
import { forgetStarts } from '@filmes/finder/pending-starts'
import { useEffect } from 'react'
import { openStorage } from '#/ui/open-storage'
import { linkPreview } from '#/ui/link-preview'
import { previewHead } from '#/ui/route-head'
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
  loaderDeps: ({ search }) => ({ voltar: search.voltar }),
  // A Dono already logged in has nothing to do here: she goes on to the
  // page she came for. On a Casa's browser nobody is, whoever's profile is open.
  beforeLoad: ({ context, search }) => {
    if (context.owner && !context.owner.casa)
      throw search.voltar
        ? redirect({ href: search.voltar })
        : redirect({ to: '/' })
  },
  // A login that comes back to a film or a series shows that title's link
  // preview (#1995), read as a visitor; the module loads only then, so the
  // entry chunk stays small.
  loader: async ({ deps: { voltar }, context: { origin } }) => {
    const id = voltar?.match(TITLE_BACK)?.[1]
    if (voltar === undefined || id === undefined) return { meta: [] }
    const { readTitlePreview } = await import('#/content/film-page')
    const preview = await readTitlePreview({ data: id })
    return {
      meta: preview
        ? linkPreview({ origin, path: signInPath(voltar), ...preview })
        : [],
    }
  },
  head: previewHead,
  component: LoginPage,
})

function LoginPage() {
  const { recusa, conta, voltar } = Route.useSearch()
  // Reached from a page whose login ended. Loaded by itself, this page runs
  // `FORGET_SITE_STARTS` in the place of this.
  useEffect(() => void forgetStarts(['site'], openStorage() ?? undefined), [])
  return <Login refusal={recusa} deleted={conta === 'excluida'} back={voltar} />
}
