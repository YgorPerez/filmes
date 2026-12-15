// Loaded only by the live-control fixture process. Move the server clock
// independently of the browser without exposing a production test endpoint.
import { existsSync } from 'node:fs'
const now = Date.now
Date.now = () =>
  now() +
  (existsSync(process.env.DATA_REPO_PATH + '/../advance-clock') ? 1800001 : 0)
