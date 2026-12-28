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
  const suggestion = JSON.stringify([block.row, block.labels, block.dBox])
  async function check() {
    await inventory.check({ ids: [id], purchase: true })
    setAccepted(suggestion)
  }
  return (
    <div className="flex flex-col items-start gap-2" aria-live="polite">
      {!pending && <BlockDetails block={block} />}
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
