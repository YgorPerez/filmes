import type { ReactNode } from 'react'
import { ConfirmForm, type Confirm } from './session-tonight'
import { TONIGHT } from './session-tonight.copy'

/** Todos toparam (#647), on the Cartaz and on the Link da Sessão: the
 * first film, in the group order, every Presente sent a yes to, as soon as
 * she did. A Dono among the Presentes confirms it as Hoje é este right
 * there (`confirm`); whoever else looks reads who confirms. */
export function SessionAllYes({
  film,
  title,
  confirm = null,
  instead = null,
}: {
  film: string
  title: string
  /** Where Confirmar posts; null for whoever cannot confirm. */
  confirm?: Confirm | null
  /** What whoever cannot confirm reads instead; "Quem abriu a Sessão
   * confirma." by default. */
  instead?: ReactNode
}) {
  const label = TONIGHT.allYes(title)
  return (
    <section
      aria-label={label}
      className="flex flex-wrap items-center gap-sm rounded-md border border-line bg-raised p-lg"
    >
      <p className="text-title-m text-balance">{label}</p>
      {confirm ? (
        <ConfirmForm confirm={confirm} film={film} label={label} />
      ) : (
        (instead ?? <p className="text-fg-2">{TONIGHT.ownerConfirms()}</p>)
      )}
    </section>
  )
}
