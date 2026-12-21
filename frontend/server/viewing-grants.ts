import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto'

type Grant = { token: string; person?: string; membership?: string }

function matches(grant: Grant, body: Record<string, unknown>) {
  return (
    body.manual === true &&
    body.person === grant.person &&
    body.membership === grant.membership
  )
}

// Only the server can open these capabilities. The enclosed pairing and PIN
// proofs still go through the normal revocation and membership checks.
export function viewingGrants(secret: () => Uint8Array) {
  const key = () =>
    createHmac('sha256', secret()).update('finder-viewing:v1').digest()
  function issue(token: string, person?: string, membership?: string) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key(), iv)
    const bytes = cipher.update(JSON.stringify({ token, person, membership }))
    return (
      'delivery.v1.' +
      Buffer.concat([iv, bytes, cipher.final(), cipher.getAuthTag()]).toString(
        'base64url',
      )
    )
  }
  function open(value: string) {
    try {
      const data = Buffer.from(value.slice('delivery.v1.'.length), 'base64url')
      const cipher = createDecipheriv(
        'aes-256-gcm',
        key(),
        data.subarray(0, 12),
      )
      cipher.setAuthTag(data.subarray(-16))
      const plain = Buffer.concat([
        cipher.update(data.subarray(12, -16)),
        cipher.final(),
      ])
      return JSON.parse(plain.toString()) as Grant
    } catch {
      return null
    }
  }
  return { issue, open, matches }
}
