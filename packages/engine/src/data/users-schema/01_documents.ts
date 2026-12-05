// The documents and the audit trail (#465). `body` holds the exact text or
// bytes the git store would write at `path`; `changes` is one row per
// transaction, as `git log` was: when, who, what for, and which paths.

export const documents = `
CREATE TABLE documents (
  path TEXT PRIMARY KEY,
  body BLOB NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE changes (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_email TEXT NOT NULL,
  message TEXT NOT NULL,
  paths TEXT NOT NULL
) STRICT;
`
