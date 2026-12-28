import { seatCheckKey, type SeatRequest } from '#/content/seat-checks'
import { useState } from 'react'
import type { Showtime } from '@filmes/finder/cinema-schedules'
import { BlockDetails, type SeatBlock } from './cinema-seats'
import { Button, AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'

export type Inventory = {
  pending: SeatRequest | null
  criteria: string
  check: (request: SeatRequest) => Promise<void>
}

function Handoff({ item, block }: { item: Showtime; block: SeatBlock }) {
  const [message, setMessage] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(block.labels.join(', '))
      setMessage('Assentos copiados.')
    } catch {
      // Browsers may deny clipboard access. The labels remain selectable.
      setMessage('Selecione e copie os números acima.')
    }
  }
  return (
    <>
      <p className="text-caption text-fg-2">
        Escolha os assentos no site oficial. Ainda não há reserva.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={copy}>
          Copiar assentos
        </Button>
        <AppLink
          href={item.checkout ?? item.cinema.url}
          target="_blank"
          rel="noreferrer"
          className={buttonClass({ variant: 'secondary' })}
        >
          {item.checkout ? 'Abrir venda oficial' : 'Ver cinema'} · {item.time}
        </AppLink>
      </div>
      {message && (
        <p role="status" className="text-caption">
          {message}
        </p>
      )}
    </>
  )
}

const reais = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

function Estimate({ item, block }: { item: Showtime; block: SeatBlock }) {
  // The published ticket price does not establish a D-BOX surcharge.
  const { price, fee } = item
  if (
    price == null ||
    fee == null ||
    !(price > 0 && fee >= 0) ||
    block.dBox !== false
  )
    return null
  const count = block.labels.length
  const total = (price + fee) * count
  if (!Number.isFinite(total)) return null
  return (
    <p className="text-body-m font-bold tabular-nums">
      Estimativa para {count === 1 ? '1 pessoa' : count + ' pessoas'} ·{' '}
      {reais.format(total)}
    </p>
  )
}

function SeatReview({ item, block }: { item: Showtime; block: SeatBlock }) {
  if (!item.seatMap) return null
  return (
    <>
      <BlockDetails block={block} map={item.seatMap} />
      <Estimate item={item} block={block} />
    </>
  )
}

export default function CinemaCheckout({
  item,
  block,
  inventory,
}: {
  item: Showtime
  block: SeatBlock
  inventory: Inventory
}) {
  const id = seatCheckKey(item)
  const pending = inventory.pending?.purchase && inventory.pending.ids[0] === id
  const [accepted, setAccepted] = useState<string>()
  const suggestion = JSON.stringify([
    block.row,
    block.start,
    block.labels,
    block.seatTypes,
  ])
  async function check() {
    await inventory.check({ ids: [id], purchase: true })
    setAccepted(suggestion)
  }
  return (
    <div className="flex w-full flex-col items-start gap-2" aria-live="polite">
      {!pending && <SeatReview item={item} block={block} />}
      {accepted && accepted !== suggestion ? (
        <>
          <p className="text-body-m">
            Os assentos mudaram. Confira a nova sugestão.
          </p>
          <Button variant="secondary" onClick={() => setAccepted(suggestion)}>
            Aceitar novos assentos
          </Button>
        </>
      ) : accepted ? (
        <Handoff item={item} block={block} />
      ) : (
        <Button
          variant="secondary"
          disabled={!!inventory.pending}
          onClick={check}
        >
          {pending ? 'Verificando assentos' : 'Comprar'} · {item.time}
        </Button>
      )}
    </div>
  )
}
