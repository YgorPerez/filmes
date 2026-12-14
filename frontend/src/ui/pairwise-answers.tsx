import { pairwiseDecisionSubmit } from '#/content/billboard-mutations'
import { MutationForm } from '#/ui/post-form'
import type { WaitingAnswers } from '@filmes/engine'
import { buttonVariants } from './session-actions'
import type { FormEventHandler } from 'react'
import { GROUP_PICK } from './group-pick.copy'
import { REWATCH } from './billboard-rewatch.copy'
import { PAIRWISE } from './pairwise.copy'

const film = (f: { title: string; year: number | null }) =>
  PAIRWISE.film(f.title, f.year)

/** What one Presente sent: the groups she picked, then her pairs, then
 * her Vi e gostei / Vi e não gostei and her Já vi, mas reveria. */
function WaitingList({
  waiting: { groups, answers, seen },
}: {
  waiting: WaitingAnswers
}) {
  const { owner } = PAIRWISE
  return (
    <ul className="list-disc pl-5">
      {groups.map((g) => (
        <li key={g.id}>
          {GROUP_PICK.chose(g.name, g.films.map((f) => f.title).join(', '))}
        </li>
      ))}
      {answers.map((a) => (
        <li key={`${a.chosen.id}-${a.other.id}`}>
          {owner.prefers(film(a.chosen), film(a.other))}
        </li>
      ))}
      {seen.map((g) => (
        <li key={g.film.id}>
          {g.reaction === 'rewatch'
            ? REWATCH.waiting(film(g.film))
            : owner.saw(film(g.film), g.reaction === 'like')}
        </li>
      ))}
    </ul>
  )
}

/** The Session's page: the groups picked (#415), the Perguntas par a par,
 * the swipe's Vi e gostei / Vi e não gostei (#378) and the Já vi, mas
 * reveria (#401) that wait for the Dono, by Presente, each with "gravar"
 * (her yes: they become taste) and "descartar", posted to `/sessoes/<id>/perguntas`. Nothing when none
 * waits. */
export function PairwiseAnswers({
  action,
  waiting,
  post,
}: {
  action: string
  waiting: ReadonlyArray<WaitingAnswers>
  post?: { onSubmit: FormEventHandler<HTMLFormElement>; busy: string | null }
}) {
  const { owner } = PAIRWISE
  if (waiting.length === 0) return null
  return (
    <section
      aria-labelledby="perguntas-par-a-par"
      className="flex flex-col gap-lg rounded-md border border-line bg-raised p-xl"
    >
      <h2 id="perguntas-par-a-par" className="text-title-m">
        {owner.title}
      </h2>
      <p className="text-fg-2">{owner.lead}</p>
      {waiting.map((hers) => (
        <MutationForm
          submit={pairwiseDecisionSubmit}
          values={{ presente: hers.person }}
          key={hers.person}

          action={action}
          onSubmit={post?.onSubmit}
          aria-label={hers.name}
          className="flex flex-col gap-sm"
        >
          <h3 className="font-bold">{hers.name}</h3>
          <WaitingList waiting={hers} />

          <div className="flex flex-wrap gap-sm">
            <button
              type="submit"
              name="decisao"
              disabled={post != null && post.busy !== null}
              value="gravar"
              className={buttonVariants({ variant: 'option' })}
            >
              {owner.record(hers.name)}
            </button>
            <button
              type="submit"
              name="decisao"
              disabled={post != null && post.busy !== null}
              value="descartar"
              className={buttonVariants({ variant: 'link' })}
            >
              {owner.discard}
            </button>
          </div>
        </MutationForm>
      ))}
      {post?.busy === 'decisao' && <p role="status">{owner.sending}</p>}
    </section>
  )
}
