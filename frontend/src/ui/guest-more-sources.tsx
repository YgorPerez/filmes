import { guestImportSubmit } from '#/content/imports-mutations'
import type { CsvPreviewer } from '#/content/csv-map'
import type { GuestImportForm, GuestImportRefusal } from '#/content/guest-link'
import { buttonVariants } from './session-actions'
import { CsvMapper } from './csv-mapper'
import { FilePicker } from './ds/file-picker'
import { ValidatedForm } from './post-form'
import { BusyLabel } from './ds/busy-label'
import { GUEST_IMPORT } from './guest-link.copy'
import { MORE_REFUSALS } from './guest-import-refusals'
import { OtherWays } from './guest-link'
import { PERSON_IMPORTS } from './imports.copy'
import { ServiceGuides } from './service-guides'

// The guest's other sources on "Traga o seu gosto" (#1490): every source
// of the Importar but Letterboxd and Trakt, folded under them. A file of
// another site (IMDb, Netflix, TV Time, Simkl; the server tells which by
// what it holds) and a CSV of anywhere with its columns, posted as the
// guest's other forms, signed by the Session's Dono. Apart from
// `guest-link.tsx`, so her film list does not load the CSV mapper.

/** The fold's forms (#1490): where they post, the guest the CSV preview
 * is for, and which of them posted last. */
export type MoreSourcesProps = {
  file: string
  csv: string
  person: string
  preview: CsvPreviewer
  from?: GuestImportForm
}

/** A file of another site the Importar reads: the server tells which by
 * what it holds. */
function OtherFileForm({
  action,
  refused,
}: {
  action: string
  refused?: string
}) {
  const { other, picker } = PERSON_IMPORTS
  const copy = GUEST_IMPORT.more.file
  return (
    <ValidatedForm
      submit={guestImportSubmit}
      values={{ acao: 'arquivo' }}
      action={action}
      label={copy.title}
      upload
      fieldMessages
      className="flex flex-col gap-sm"
    >
      {(busy, said) => (
        <>
          <h3 className="text-title-s">{copy.title}</h3>

          <FilePicker
            name="arquivo"
            label={other.file}
            accept=".zip,application/zip,.csv,text/csv,.json,application/json"
            extensions={['.zip', '.csv', '.json']}
            wrongType={other.wrongType}
            copy={picker}
            error={said('arquivo') ?? refused}
          />
          <button
            type="submit"
            disabled={busy}
            className={buttonVariants({
              variant: 'option',
              className: 'self-start',
            })}
          >
            <BusyLabel
              busy={busy}
              label={copy.send}
              pending={GUEST_IMPORT.sending}
            />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

/** Every other source of the Importar, folded under Letterboxd and Trakt
 * (#1490): how to get each site's file, the file, and a CSV of anywhere
 * with its columns. Open when the last post of one came back refused. */
export function GuestMoreSources({
  more,
  refusal,
}: {
  more: MoreSourcesProps
  refusal?: GuestImportRefusal
}) {
  const said = refusal && MORE_REFUSALS[refusal]
  return (
    <OtherWays open={said !== undefined} summary={GUEST_IMPORT.more.title}>
      <ServiceGuides />
      <OtherFileForm
        action={more.file}
        refused={more.from === 'outro' ? said : undefined}
      />
      <CsvMapper
        slug={more.person}
        preview={more.preview}
        action={more.csv}
        refused={more.from === 'csv' ? said : undefined}
        plain
      />
    </OtherWays>
  )
}
