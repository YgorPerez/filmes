import { reportFailure } from '@filmes/finder/failure-report'
import { useState } from 'react'
import { AppLink, Button } from './ds/button'
import { TextField } from './ds/field'

export type TripOrigin = { latitude: number; longitude: number; label: string }

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid address response')
  return value as Record<string, unknown>
}
function coordinate(value: unknown, max: number) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    Math.abs(value) > max
  )
    throw new Error('Invalid coordinate')
  return value
}
function point(value: unknown): TripOrigin {
  const { geometry, properties } = record(value)
  const { coordinates } = record(geometry)
  if (!Array.isArray(coordinates)) throw new Error('Missing coordinates')
  const longitude = coordinate(coordinates[0], 180)
  const latitude = coordinate(coordinates[1], 90)
  const fields = record(properties)
  const label = [
    fields.name,
    fields.street,
    fields.housenumber,
    fields.district,
    fields.city,
    fields.state,
    fields.postcode,
    fields.country,
  ]
    .filter((field) => typeof field === 'string' && field.trim())
    .join(', ')
  if (!label) throw new Error('Missing address')
  return { label, latitude, longitude }
}

// The public Photon demo permits very occasional searches only. Query on
// explicit submit, never on keystrokes. Switch to self-hosting before scaling.
async function addresses(query: string) {
  const url = new URL('https://photon.komoot.io/api/')
  url.searchParams.set('q', query)
  url.searchParams.set('limit', '5')
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) {
    reportFailure({ operation: 'action', code: 'photon_' + response.status })
    return null
  }
  const { features } = record(await response.json())
  if (!Array.isArray(features)) throw new Error('Invalid address response')
  const matches = features.map(point)
  return [
    ...new Map(matches.map((match) => [JSON.stringify(match), match])).values(),
  ]
}

function currentPosition(
  success: (point: TripOrigin) => void,
  failed: (code: number) => void,
) {
  if (!navigator.geolocation) {
    failed(0)
    return
  }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) =>
      success({
        label: 'Localização atual',
        latitude: coords.latitude,
        longitude: coords.longitude,
      }),
    (error) => failed(error.code),
    { timeout: 10000 },
  )
}

export type LocationProvider = {
  search: typeof addresses
  locate: typeof currentPosition
}

function lookupFailure(error: unknown) {
  reportFailure({
    operation: 'action',
    code:
      error instanceof DOMException && error.name === 'TimeoutError'
        ? 'photon_timeout'
        : error instanceof TypeError
          ? 'photon_network'
          : 'photon_response',
  })
  return null
}

type OriginPickerProps = {
  choose: (origin: TripOrigin) => void
  location?: LocationProvider
}

function useTripOrigin({
  choose,
  location = { search: addresses, locate: currentPosition },
}: OriginPickerProps) {
  const [address, setAddress] = useState('')
  const [choices, setChoices] = useState<TripOrigin[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  function start() {
    setBusy(true)
    setMessage('')
    setChoices([])
  }
  function select(value: TripOrigin) {
    setBusy(false)
    setChoices([])
    setAddress('')
    choose(value)
  }
  function gps() {
    start()
    location.locate(select, (code) => {
      setBusy(false)
      if (code !== 1)
        reportFailure({ operation: 'action', code: 'geolocation_' + code })
      setMessage(
        code === 1
          ? 'Localização negada. Digite um endereço.'
          : 'Localização indisponível. Digite um endereço.',
      )
    })
  }
  async function lookup() {
    start()
    const located = await location.search(address.trim()).catch(lookupFailure)
    setBusy(false)
    if (!located)
      setMessage(
        'Busca indisponível. Tente de novo ou use a localização atual.',
      )
    else if (!located.length)
      setMessage('Nenhum endereço encontrado. Inclua a cidade.')
    else setChoices(located)
  }
  return {
    address,
    setAddress,
    choices,
    setChoices,
    busy,
    message,
    setMessage,
    lookup,
    gps,
    select,
  }
}

export function TripOriginPicker(props: OriginPickerProps) {
  const picker = useTripOrigin(props)
  const { busy, gps, message, choices, select } = picker
  return (
    <>
      <Button
        className="self-start"
        variant="secondary"
        disabled={busy}
        onClick={gps}
      >
        Usar localização atual
      </Button>
      <AddressForm picker={picker} />
      <div role="status">{busy ? 'Buscando localização…' : message}</div>
      {choices.length > 0 && (
        <div className="flex flex-col gap-2">
          <p>Escolha o ponto de partida</p>
          {choices.map((choice) => (
            <Button
              variant="secondary"
              className="text-left wrap-anywhere"
              key={JSON.stringify(choice)}
              onClick={() => select(choice)}
            >
              {choice.label}
            </Button>
          ))}
        </div>
      )}
    </>
  )
}

function AddressForm({ picker }: { picker: ReturnType<typeof useTripOrigin> }) {
  const { address, setAddress, setChoices, setMessage, busy, lookup } = picker
  return (
    <>
      <form
        autoComplete="off"
        className="grid items-end gap-2 min-[700px]:grid-cols-[1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault()
          if (address.trim() && !busy) void lookup()
        }}
      >
        <TextField
          label="Endereço ou ponto de referência"
          value={address}
          maxLength={200}
          disabled={busy}
          onChange={(event) => {
            setChoices([])
            setMessage('')
            setAddress(event.target.value)
          }}
        />
        <Button
          type="submit"
          variant="secondary"
          disabled={busy || !address.trim()}
        >
          Buscar endereço
        </Button>
      </form>
      <p className="text-caption text-fg-2">
        Ao buscar, você envia o texto ao Photon. O Finder não guarda o ponto de
        partida.{' '}
        <AppLink
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          © colaboradores do OpenStreetMap
        </AppLink>
      </p>
    </>
  )
}
