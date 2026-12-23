import type { ComponentProps } from 'react'
import { TextField } from './ds/field'

/** A field that looks something up by its name: the glass, and nothing filled in by the browser. */
export function SearchField(
  props: Omit<ComponentProps<typeof TextField>, 'type' | 'icon'>,
) {
  return <TextField type="search" icon="search" autoComplete="off" {...props} />
}
