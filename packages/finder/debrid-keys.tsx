// The Casa's debrid keys in its administration on the phone and the TV
// (#3449), as the site's page has them (#3447): one per service, each with
// how it answers and the ways to order and remove it, then the form that adds
// a service or changes a key. No key comes back from the server.
import { useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, dangerLabel, FieldsForm, label } from './access'
import {
  DEBRID_STATUS,
  DebridFields,
  HOUSEHOLDS,
  SERVICE_SITES,
  statusLine,
  type AdminPage,
  type DebridKey,
  type DebridService,
  type DeviceStatuses,
} from './administration'
import { body } from './cinema'
import {
  debridFocus,
  debridToFill,
  movedDebrid,
  type DebridStep,
} from './debrid-order'
import { shortDate } from './dates'
import { debridSaved, platformKeyLines, SERVICE_WORDS } from './household-page'
import { SectionTitle } from './page-parts'
import { ServiceSite } from './service-site'

const page = HOUSEHOLDS.page
const SERVICES = Object.keys(page.debridServices) as DebridService[]

type Command = Record<string, unknown>
type Statuses = NonNullable<DeviceStatuses['debridKeys']>
type Props = {
  /** In the Casa's order. */
  keys: readonly DebridKey[]
  /** How each one answers; empty until the services do. */
  statuses: Statuses
  /** The Casa may use a Chave do Finder (#3451). */
  platformKey?: boolean
  /** Its request for one (#4022); null or absent with nothing to ask. */
  keyRequest?: AdminPage['keyRequest']
  save: (command: Command) => void
  /** Saves after she confirms; `danger` takes something away. */
  confirmed: (
    title: string,
    command: Command,
    clear?: () => void,
    danger?: boolean,
  ) => void
  field: (
    title: string,
    value: string,
    change: (value: string) => void,
    secret: boolean,
    limit: number,
  ) => ReactNode
}

export function DebridKeys({
  keys,
  statuses,
  platformKey,
  keyRequest,
  save,
  confirmed,
  field,
}: Props) {
  const lent = platformKeyLines(platformKey, keys, statuses)
  const services = keys.map(({ service }) => service)
  const [step, setStep] = useState<DebridStep | { did: 'ask' }>()
  const [picked, setPicked] = useState<DebridService>()
  const [key, setKey] = useState('')
  const refused = statuses.flatMap(({ service, status }) =>
    status.state === 'refused' ? [service] : [],
  )
  const service = picked ?? debridToFill(SERVICES, services, refused)
  const requestedOn = keyRequest?.requestedOn
  // Asking takes its button away: the remote goes on to the form.
  const standing =
    step?.did === 'ask'
      ? requestedOn
        ? 'form'
        : undefined
      : debridFocus(step, services)
  function move(moved: DebridService, way: 'up' | 'down') {
    setStep({ did: way, service: moved })
    save({
      action: 'debrid-ordem',
      services: movedDebrid(services, moved, way),
    })
  }
  function remove(removed: DebridService, index: number) {
    confirmed(
      removeLabel(removed),
      { action: 'debrid-remover', service: removed },
      () => setStep({ did: 'remove', service: removed, index }),
      true,
    )
  }
  return (
    <>
      <Text className={body}>{SERVICE_WORDS.debrid.lead}</Text>
      {lent.covers && (
        <Text className="text-body-m text-error">{lent.covers}</Text>
      )}
      {lent.may && <Text className={body}>{lent.may}</Text>}
      {requestedOn && (
        <Text className={body}>
          {page.keyRequested(shortDate(requestedOn))}
        </Text>
      )}
      {requestedOn === null && (
        <>
          <Text className={body}>{page.keyRequestLead}</Text>
          <Choice
            onPress={() => {
              setStep({ did: 'ask' })
              save({ action: 'debrid-pedir' })
            }}
          >
            <Text className={label}>{page.keyRequest}</Text>
          </Choice>
        </>
      )}
      {keys.length > 0 && <SectionTitle>{page.debridKeys}</SectionTitle>}
      {keys.length > 1 && <Text className={body}>{page.debridOrder}</Text>}
      {keys.map((saved, index) => (
        <KeyCard
          // By its place: what moves is the words, and the remote stays on a
          // button that is still there.
          key={index}
          saved={saved}
          status={statuses.find((one) => one.service === saved.service)?.status}
          first={index === 0}
          last={index === keys.length - 1}
          standing={
            typeof standing === 'object' && standing.index === index
              ? standing.on
              : undefined
          }
          move={(way) => move(saved.service, way)}
          remove={() => remove(saved.service, index)}
        />
      ))}
      {keys.length > 0 && (
        <>
          <SectionTitle>{page.debridChange}</SectionTitle>
          <Text className={body}>{page.debridChangeLead}</Text>
        </>
      )}
      <DebridFields
        select={(_, options) =>
          options.map(([id, title], index) => (
            <Choice
              key={id}
              preferred={standing === 'form' && index === 0}
              onPress={() => setPicked(id as DebridService)}
            >
              <Text className={label}>
                {(id === service ? '✓ ' : '') + title}
              </Text>
            </Choice>
          ))
        }
        secret={(title, limit) => (
          <>
            <ServiceSite site={SERVICE_SITES.debrid(service)} />
            <FieldsForm
              submit={
                <Choice
                  onPress={() =>
                    confirmed(
                      page.debridSave,
                      { action: 'debrid', service, key },
                      () => setKey(''),
                    )
                  }
                >
                  <Text className={label}>{page.debridSave}</Text>
                </Choice>
              }
            >
              {field(
                title,
                key,
                (value) => {
                  // A service that answers late no longer changes the choice.
                  setPicked(service)
                  setKey(value)
                },
                true,
                limit,
              )}
            </FieldsForm>
          </>
        )}
        submit={() => null}
      />
    </>
  )
}

const removeLabel = (service: DebridService) =>
  `${page.debridRemove} do ${page.debridServices[service]}`

/** One key: what it is, how it answers, and what she may do to it, side by
 * side for the remote. */
function KeyCard({
  saved,
  status,
  first,
  last,
  standing,
  move,
  remove,
}: {
  saved: DebridKey
  status: Statuses[number]['status'] | undefined
  first: boolean
  last: boolean
  /** The button the remote stands on after her last change. */
  standing: DebridStep['did'] | undefined
  move: (way: 'up' | 'down') => void
  remove: () => void
}) {
  const name = page.debridServices[saved.service]
  const way = (words: string, to: 'up' | 'down') => (
    <Choice
      accessibilityLabel={`${words} ${name}`}
      preferred={standing === to}
      onPress={() => move(to)}
    >
      <Text className={label}>{words}</Text>
    </Choice>
  )
  return (
    <View className="gap-3 rounded-md border border-line bg-raised p-4">
      <View className="gap-1">
        <Text className={label}>{name}</Text>
        {!saved.plays && (
          <Text className={body}>{page.debridWaiting([name])}</Text>
        )}
        {status && (
          <Text
            className={
              status.state === 'refused' ? 'text-body-m text-error' : body
            }
          >
            {statusLine(status, {
              refused: DEBRID_STATUS.refused,
              active: (detail) =>
                DEBRID_STATUS.active({ ...detail, account: 'da Casa' }),
            })}
          </Text>
        )}
        <Text className={body}>{debridSaved(saved)}</Text>
      </View>
      <View className="flex-row flex-wrap gap-3">
        {!first && way(page.debridUp, 'up')}
        {!last && way(page.debridDown, 'down')}
        <Choice
          danger
          accessibilityLabel={removeLabel(saved.service)}
          preferred={standing === 'remove'}
          onPress={remove}
        >
          <Text className={dangerLabel}>{page.debridRemove}</Text>
        </Choice>
      </View>
    </View>
  )
}
