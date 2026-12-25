// Stops the server that starts with a wrong variable, before it listens (#3492).
import { definePlugin } from 'nitro'
import { checkVariables } from './variables.server'

export default definePlugin(() => checkVariables(process.env))
