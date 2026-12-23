import { Fragment, type ReactNode } from 'react'

/** The line under an item: its parts joined by a middle dot. */
export function Meta({ parts }: { parts: readonly ReactNode[] }) {
  return (
    <span className="text-caption text-fg-2">
      {parts
        .filter((part) => part !== null && part !== false && part !== '')
        .map((part, index) => (
          <Fragment key={index}>
            {index > 0 && ' · '}
            {part}
          </Fragment>
        ))}
    </span>
  )
}
