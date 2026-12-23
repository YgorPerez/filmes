import { createFileRoute } from '@tanstack/react-router'
import { sessionLinkHeaders } from '#/content/paths'
import { ConnectPhoneLanding } from '#/ui/connect-phone-landing'

// Where a phone's own camera lands on the QR of "Conectar celular" (#3035).
// The app connects the phone; opening the page claims nothing.
export const Route = createFileRoute('/controle')({
  validateSearch: ({ codigo }): { codigo: string | undefined } => ({
    codigo:
      typeof codigo === 'string' && /^[A-HJ-NP-Z]{8}$/.test(codigo)
        ? codigo
        : undefined,
  }),
  headers: () => sessionLinkHeaders,
  component: ConnectPhoneRoute,
})

function ConnectPhoneRoute() {
  return <ConnectPhoneLanding code={Route.useSearch().codigo} />
}
