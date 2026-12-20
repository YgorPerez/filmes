import {
  castVotesNow,
  recommendSession,
  personCreate,
  type CastVotesRequest,
} from '../../src/index.ts'
import type { useFixture } from '../fixture.ts'
export async function open(
  fixture: ReturnType<typeof useFixture>,
  attendees = ['bruno', 'iara', 'teo'],
  count = 5,
) {
  const { session, films } = await fixture.ok(
    recommendSession({ attendees, count }),
  )
  const send = (
    person: string,
    shared: CastVotesRequest['shared'],
    film = '',
    vote?: 'yes' | 'no',
    response?: 'want' | 'willing',
  ) =>
    fixture.ok(
      castVotesNow({
        session: session.id,
        person,
        shared,
        deck: [film],
        votes: vote ? [{ film, vote, response }] : [],
      }),
    )
  return { send, session: session.id, ids: films.map((f) => f.id) }
}

export async function fiveAttendees(fixture: ReturnType<typeof useFixture>) {
  return [
    'bruno',
    'iara',
    'teo',
    (await fixture.ok(personCreate({ name: 'Lia' }))).person,
    (await fixture.ok(personCreate({ name: 'Bia' }))).person,
  ]
}
