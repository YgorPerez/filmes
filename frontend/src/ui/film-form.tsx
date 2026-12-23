import type { ComponentProps } from 'react'
import { filmActionSubmit } from '#/content/gallery'
import { ValidatedForm } from './post-form'

/** A form that does something with the title, at `/filme/<id>/acao`. */
export function FilmForm(
  props: Omit<ComponentProps<typeof ValidatedForm>, 'submit'>,
) {
  return <ValidatedForm submit={filmActionSubmit} {...props} />
}
