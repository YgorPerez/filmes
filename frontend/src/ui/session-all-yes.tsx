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
}: {
  film: string
  title: string
  /** Where Confirmar posts; null for whoever cannot confirm. */
  confirm?: Confirm | null
}) {
  const label = TONIGHT.allYes(title)
  return (
    <section
      aria-label={label}
      className="flex flex-wrap items-center gap-sm rounded-card border border-rule bg-surface p-lg"
    >
      <p className="font-display text-step-title text-balance">{label}</p>
      {confirm ? (
        <ConfirmForm confirm={confirm} film={film} label={label} />
      ) : (
        <p className="text-ink-2">{TONIGHT.ownerConfirms}</p>
      )}
    </section>
  )
}
