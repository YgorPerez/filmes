import { screen, within } from '@testing-library/react'
import { OPTIONS, type RequestOptions } from './new-session.fixture'
import { ONLY_OURS } from './only-ours-open'
import { OFFERED } from './only-ours.fixture'

// The Casa and the queries the tests of Só o que temos (#500) and of a
// Casa's chip (#1578) share, split in files to keep each under its time
// ceiling.

export const CASA = {
  household: 'casa-do-bruno',
  name: 'Casa do Bruno',
  members: ['bruno', 'iara'],
  memberNames: ['Bruno', 'Iara'],
  defaults: {},
  services: [OFFERED[0]!, OFFERED[3]!],
}

export const WITH_CASA: RequestOptions = {
  ...OPTIONS,
  households: [CASA],
  services: OFFERED,
}

/** The Só o que temos choice of the Onde step. */
export const chip = () =>
  screen.getByRole('radio', { name: 'Só o que temos', hidden: true })

/** The Tanto faz choice of the Onde step. */
export const anyWhere = () =>
  within(
    screen.getByRole('radiogroup', { name: ONLY_OURS.where, hidden: true }),
  ).getByRole('radio', { name: 'Tanto faz', hidden: true })
