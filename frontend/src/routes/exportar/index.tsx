import { createFileRoute } from '@tanstack/react-router'
import { moved, MOVED_TO } from '#/content/moved'

// The export page is gone: its downloads are on Importar e exportar
// (#1301). The old path goes to the Dono's own.
export const Route = createFileRoute('/exportar/')({
  beforeLoad: ({ location }) => moved(MOVED_TO.export, location.searchStr),
})
