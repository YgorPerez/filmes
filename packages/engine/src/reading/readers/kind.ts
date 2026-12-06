// The kind of title: "série", "seriado", "uma série pra começar" ask for
// Séries de TV (#512). Films are the default, so no words ask for them.

import { flagReader } from '../reader.ts'

export const kindReader = flagReader(
  'kind',
  'kind',
  { kind: 'show' },
  'Série de TV',
)
