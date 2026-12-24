import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  DEBRID_STATUS,
  DebridFields,
  HOUSEHOLDS,
  SERVICE_SITES,
  statusLine,
  type DebridService,
} from '@filmes/finder/administration'
import type { OperationsNotice, OperationsRefusal } from '#/content/operations'
import {
  PLATFORM_KEYS_PATH,
  platformKeySubmit,
  type PlatformKey,
  type PlatformKeyStatus,
  type PlatformKeyStatuses,
} from '#/content/platform-keys'
import { shortDate } from './dates'
import { Button } from './ds/button'
import { FoldRow } from './ds/fold-row'
import { SkeletonText } from './ds/skeleton'
import { PickField, SecretField } from './household-field'
import { Alert, Submit } from './person-parts'
import { ValidatedForm } from './post-form'
import { Item, Items, Section } from './section-parts'
import { ServiceSiteLink } from './service-site-link'

// The Chaves do Finder on Operações (#3448): one per debrid service, in the
// order the Casas use them, each with its account and its premium. A key is
// never shown back. What the services' terms say stays in ADR 0020.

const SERVICES = HOUSEHOLDS.page.debridServices

const COPY = {
  title: 'Chaves do Finder',
  lead: 'Contas de debrid do Finder para as Casas autorizadas na lista abaixo. Uma por serviço, usadas nesta ordem.',
  empty: 'Nenhuma chave ainda.',
  unavailable: 'Não deu para carregar as chaves. Recarregue a página.',
  since: (day: string) => `Salva em ${shortDate(day)}`,
  unreadable: 'O servidor não consegue mais abrir esta chave. Salve de novo.',
  unread: 'Não deu para conferir a conta agora.',
  add: 'Adicionar ou trocar chave',
  up: 'Subir',
  down: 'Descer',
  remove: 'Remover',
  moving: 'Movendo…',
  upOf: (service: string) => `Subir ${service}`,
  downOf: (service: string) => `Descer ${service}`,
  removeOf: (service: string) => `Remover a chave do ${service}`,
  done: {
    'chave-salva': 'Chave salva.',
    'chave-movida': 'Ordem salva.',
    'chave-removida': 'Chave removida.',
  } as Partial<Record<OperationsNotice, string>>,
  refusals: {
    'chave-recusada': HOUSEHOLDS.refusals['debrid-recusado'],
    'servico-fora': HOUSEHOLDS.refusals['debrid-fora'],
  } as Partial<Record<OperationsRefusal, string>>,
}

function KeyStatus({ status }: { status: PlatformKeyStatus | undefined }) {
  if (!status) return <p className="text-caption text-fg-2">{COPY.unread}</p>
  const broken = status.state === 'refused' || status.state === 'unreadable'
  return (
    <p
      data-service-status={status.state}
      className={`text-caption ${broken ? 'text-error' : 'text-fg-2'}`}
    >
      {status.state === 'unreadable'
        ? COPY.unreadable
        : statusLine(status, DEBRID_STATUS)}
    </p>
  )
}

/** A button of a key's row, which posts `acao` for its service. */
function KeyAction({
  service,
  action,
  label,
  text,
  busyText,
}: {
  service: DebridService
  action: 'subir' | 'descer' | 'remover'
  label: string
  text: string
  busyText: string
}) {
  return (
    <ValidatedForm
      submit={platformKeySubmit}
      values={{ acao: action, servico: service }}
      action={PLATFORM_KEYS_PATH}
    >
      {(sending) => (
        <Button
          type="submit"
          variant={action === 'remover' ? 'danger' : 'quiet'}
          disabled={sending}
          aria-label={label}
        >
          {sending ? busyText : text}
        </Button>
      )}
    </ValidatedForm>
  )
}

function KeyActions({
  service,
  first,
  last,
}: {
  service: DebridService
  first: boolean
  last: boolean
}) {
  const name = SERVICES[service]
  return (
    <div className="flex flex-wrap gap-2">
      {!first && (
        <KeyAction
          service={service}
          action="subir"
          label={COPY.upOf(name)}
          text={COPY.up}
          busyText={COPY.moving}
        />
      )}
      {!last && (
        <KeyAction
          service={service}
          action="descer"
          label={COPY.downOf(name)}
          text={COPY.down}
          busyText={COPY.moving}
        />
      )}
      <KeyAction
        service={service}
        action="remover"
        label={COPY.removeOf(name)}
        text={COPY.remove}
        busyText={HOUSEHOLDS.page.debridRemoving}
      />
    </div>
  )
}

function KeyForm() {
  const [service, setService] = useState<DebridService>('real-debrid')
  return (
    <ValidatedForm
      submit={platformKeySubmit}
      values={{ acao: 'salvar' }}
      action={PLATFORM_KEYS_PATH}
      label={COPY.add}
      className="flex flex-col gap-2.5"
    >
      {(busy) => (
        <DebridFields
          select={(title, options) => (
            <PickField
              label={title}
              name="servico"
              value={service}
              onChange={(event) =>
                setService(event.currentTarget.value as DebridService)
              }
              options={options.map(([value, label]) => ({ value, label }))}
            />
          )}
          secret={(title, limit, hint) => (
            <>
              <ServiceSiteLink site={SERVICE_SITES.debrid(service)} />
              <SecretField
                label={title}
                busy={busy}
                name="chave"
                maxLength={limit}
                placeholder={hint}
              />
            </>
          )}
          submit={(title) => (
            <Submit disabled={busy}>
              {busy ? HOUSEHOLDS.page.debridSaving : title}
            </Submit>
          )}
        />
      )}
    </ValidatedForm>
  )
}

function KeyList({
  keys,
  loadedAt,
  readStatuses,
}: {
  keys: readonly PlatformKey[]
  loadedAt: number
  readStatuses: () => Promise<PlatformKeyStatuses | null>
}) {
  const { data: statuses, isPending } = useQuery({
    queryKey: ['operacoes', 'chaves', loadedAt],
    queryFn: readStatuses,
    enabled: keys.length > 0,
  })
  return (
    <Items empty={COPY.empty}>
      {keys.map(({ service, configuredOn }, index) => (
        <Item
          key={service}
          id={`chave-${service}`}
          actions={
            <KeyActions
              service={service}
              first={index === 0}
              last={index === keys.length - 1}
            />
          }
        >
          <span className="font-semibold">{SERVICES[service]}</span>
          {isPending ? (
            <SkeletonText width="24ch" />
          ) : (
            <KeyStatus status={statuses?.[service]} />
          )}
          <p className="text-caption text-fg-2">{COPY.since(configuredOn)}</p>
        </Item>
      ))}
    </Items>
  )
}

/** The keys, their order and the form that saves one; `keys` is null when
 * they did not load. `loadedAt` is when the page last read them: the
 * accounts are read again with it. */
export function PlatformKeysSection({
  keys,
  loadedAt,
  readStatuses,
  notice,
  refusal,
}: {
  keys: readonly PlatformKey[] | null
  loadedAt: number
  readStatuses: () => Promise<PlatformKeyStatuses | null>
  notice?: OperationsNotice
  refusal?: OperationsRefusal
}) {
  const done = notice && COPY.done[notice]
  const refused = refusal && COPY.refusals[refusal]
  return (
    <Section id="chaves-do-finder" title={COPY.title} lead={COPY.lead}>
      {done && (
        <p role="status" className="text-caption text-fg-2">
          {done}
        </p>
      )}
      {keys === null ? (
        <p className="text-fg-2">{COPY.unavailable}</p>
      ) : (
        <>
          <KeyList
            keys={keys}
            loadedAt={loadedAt}
            readStatuses={readStatuses}
          />
          {refused && <Alert>{refused}</Alert>}
          {keys.length === 0 ? (
            <KeyForm />
          ) : (
            <FoldRow summary={COPY.add} open={refused !== undefined}>
              <KeyForm />
            </FoldRow>
          )}
        </>
      )}
    </Section>
  )
}
