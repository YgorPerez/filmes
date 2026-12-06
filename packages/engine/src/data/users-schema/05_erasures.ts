// The erasures of "Excluir minha conta" (#606, research #590): one row per
// document removed, with the hashes of the Conta and of the path, never
// either in the clear. A `VACUUM INTO` copy restored after a failure still
// has her; the restore applies every erasure newer than the copy before the
// app serves.

export const erasures = `
CREATE TABLE erasures (
  at TEXT NOT NULL,
  account_hash TEXT NOT NULL,
  path_hash TEXT
) STRICT;
`
