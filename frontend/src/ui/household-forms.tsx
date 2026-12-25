import type { ReactNode } from 'react'
import { householdActionPath } from '#/content/session-request'
import { householdActionSubmit, tvSubmit } from '#/content/lists'
import { ValidatedForm } from './post-form'

// The forms of a Casa's page and of its Ajustes técnicos.

/** A form of the page, with its `acao`: `children` see whether it posts. */
export function HouseholdForm({
  values,
  slug,
  action,
  label,
  className,
  children,
}: {
  values?: Record<string, string | readonly string[] | undefined>
  slug: string
  action: string
  label: string
  className?: string
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm
      submit={householdActionSubmit}
      values={{ ...values, acao: action }}
      action={householdActionPath(slug)}
      label={label}
      className={className}
    >
      {(busy) => <>{children(busy)}</>}
    </ValidatedForm>
  )
}

/** A form about the Casa's devices. */
export function DeviceForm({
  values,
  children,
}: {
  values: Record<string, string>
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm action="/tv" submit={tvSubmit} values={values}>
      {(busy) => <>{children(busy)}</>}
    </ValidatedForm>
  )
}
