import {
  PLAYBACK_TOGGLE_PATH,
  playbackToggleSubmit,
} from '#/content/session-mutations'
import type { PlaybackHousehold } from '#/content/operations-page'
import { shortDate } from './dates'
import { Submit } from './person-parts'
import { Item, Items, Section } from './section-parts'
import { Meta } from './meta-line'
import { ValidatedForm } from './post-form'

// Reprodução liberada (#2610): every Casa on Operações, with the switch that lets it play. Off for a new Casa.

const COPY = {
  title: 'Reprodução nas Casas',
  lead: 'Só a Casa liberada aqui recebe fontes e mostra o botão de assistir, no site, no celular e na TV.',
  empty: 'Nenhuma Casa ainda.',
  unavailable: 'Não deu para carregar as Casas. Recarregue a página.',
  members: (n: number) => (n === 1 ? '1 membro' : `${n} membros`),
  on: (day: string) => `Liberada em ${shortDate(day)}`,
  off: 'Sem reprodução',
  enable: 'Liberar',
  disable: 'Bloquear',
  enabling: 'Liberando…',
  disabling: 'Bloqueando…',
  done: {
    liberada: 'Casa liberada para reproduzir.',
    bloqueada: 'A Casa não reproduz mais.',
  },
}

function Toggle({ casa }: { casa: PlaybackHousehold }) {
  const on = casa.enabledOn !== null
  return (
    <ValidatedForm
      submit={playbackToggleSubmit}
      values={{ casa: casa.household, liberar: on ? 'nao' : 'sim' }}
      action={PLAYBACK_TOGGLE_PATH}
    >
      {(sending) => (
        <Submit
          disabled={sending}
          aria-label={`${on ? COPY.disable : COPY.enable} ${casa.name}`}
        >
          {sending
            ? on
              ? COPY.disabling
              : COPY.enabling
            : on
              ? COPY.disable
              : COPY.enable}
        </Submit>
      )}
    </ValidatedForm>
  )
}

/** The Casas and their switch; `households` is null when the list did
 * not load. */
export function PlaybackSection({
  households,
  notice,
}: {
  households: readonly PlaybackHousehold[] | null
  notice?: 'liberada' | 'bloqueada'
}) {
  return (
    <Section id="reproducao" title={COPY.title} lead={COPY.lead}>
      {notice && (
        <p role="status" className="text-caption text-fg-2">
          {COPY.done[notice]}
        </p>
      )}
      {households === null ? (
        <p className="text-fg-2">{COPY.unavailable}</p>
      ) : (
        <Items empty={COPY.empty}>
          {households.map((casa) => (
            <Item
              key={casa.household}
              id={`reproducao-${casa.household}`}
              actions={<Toggle casa={casa} />}
            >
              <span className="font-semibold">{casa.name}</span>
              <Meta
                parts={[
                  COPY.members(casa.members),
                  casa.enabledOn === null ? COPY.off : COPY.on(casa.enabledOn),
                ]}
              />
            </Item>
          ))}
        </Items>
      )}
    </Section>
  )
}
