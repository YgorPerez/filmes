import { useEffect, useRef, useState } from 'react'
import { NEW_LIST } from '@filmes/finder/new-list-words'
import { Button } from './button'
import type { CardMenuMarks } from './card-menu'
import type { HomeFilm } from './finder-home'
import { NewListForm } from './new-list-form'

export type CardNewListProps = {
  film: HomeFilm
  create: NonNullable<CardMenuMarks['onNewList']>
  back: () => void
  close: () => void
}

/** The form of a new Lista, in the place of the options. */
export function CardNewList({ film, create, back, close }: CardNewListProps) {
  const field = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  useEffect(() => field.current?.focus(), [])
  const send = async (title: string) => {
    setState('busy')
    const answer = await create(title)
    if (answer === 'failed') return setState('failed')
    back()
    if (answer) close()
  }
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-title-s text-fg">{NEW_LIST.title}</h3>
      <NewListForm
        field={field}
        hint={NEW_LIST.starts(film.title)}
        busy={state === 'busy'}
        failed={state === 'failed'}
        send={(_, title) => void send(title)}
      />
      <Button type="button" variant="quiet" onClick={back}>
        {NEW_LIST.back}
      </Button>
    </div>
  )
}
