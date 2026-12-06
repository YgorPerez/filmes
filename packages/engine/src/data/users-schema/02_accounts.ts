// The accounts of open sign-up (#497, ADR 0010): one per Google `sub`,
// with the e-mail Google gave last and her own Pessoa, and who may see and
// edit which Pessoa (`self`: the account is her; `keeper`: it looks after
// her). Here whichever store is on, so sign-up does not wait for the
// cutover.

export const accounts = `
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  created_on TEXT NOT NULL,
  person TEXT NOT NULL UNIQUE
) STRICT;
CREATE TABLE person_access (
  person TEXT NOT NULL,
  account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('self', 'keeper')),
  PRIMARY KEY (person, account)
) STRICT;
CREATE INDEX person_access_account ON person_access (account);
`
