import { createFileRoute } from '@tanstack/react-router'
import { guestImportPostPath, guestImportSearch } from '#/content/guest-link'
import { GuestImport } from '#/ui/guest-link'

// A guest's own Letterboxd or Trakt on the Link da Sessão (#399). The
// parent (`participar.tsx`) checked the link and shows this only once a
// Presente is chosen; only a guest of the Session gets the forms.
export const Route = createFileRoute('/participar/importar/')({
  validateSearch: guestImportSearch,
  component: GuestImportRoute,
})

function GuestImportRoute() {
  const { participation, home } = Route.useRouteContext()
  const { chave, erro, feito, notas, vistos } = Route.useSearch()
  const selected = participation?.selected
  if (!participation || !selected || !chave || !home) return null
  return (
    <GuestImport
      guest={selected.guest === true}
      action={guestImportPostPath(
        participation.session,
        chave,
        selected.person,
      )}
      back={home}
      refusal={erro}
      done={feito && { notice: feito, ratings: notas ?? 0, seen: vistos ?? 0 }}
    />
  )
}
