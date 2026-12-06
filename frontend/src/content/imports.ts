import { createServerFn } from '@tanstack/react-start'
import { csvPreviewRequest, type CsvPreviewer } from './csv-map'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

/** What a Pessoa's import page shows (`importsPage`). A request with no
 * Dono is refused: the page gate does not protect a server function. */
export const readImportsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appImportsPage } = await import('#/platform/imports')
    return appImportsPage(data, context.owner.person)
  })

/** What the resolution queue shows (`queuePage`). */
export const readQueue = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appQueuePage } = await import('#/platform/imports')
    return appQueuePage()
  })

/** A mapped CSV's preview (#645): its first rows resolved, nothing
 * written. A POST, for the file's text. */
export const previewCsvFile = createServerFn({ method: 'POST' })
  .middleware([ownerMiddleware])
  .validator(csvPreviewRequest)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appCsvPreview } = await import('#/platform/imports')
    return appCsvPreview(data)
  })

/** The mapper's previewer: the server function, by its data. */
export const previewCsv: CsvPreviewer = (request) =>
  previewCsvFile({ data: request })
