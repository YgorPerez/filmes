// The Restrição no_violence: "nada violento", "sem tiroteio" (#539).

import { noViolenceModule } from '../../recommendation/constraints/no-violence.ts'
import { flagReader } from '../reader.ts'

export const noViolenceReader = flagReader(
  'noViolence',
  'no_violence',
  { noViolence: true },
  noViolenceModule.label({ name: 'no_violence' }),
)
