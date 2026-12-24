/** The approval a device's QR opens on the Casa's page (#3039): the device,
 * its code, and the Pessoa when it asks for a Conta. */
export type ApprovalRequest = {
  readonly device: string
  readonly code: string
  readonly person?: string
}

/** The query of a device's QR, as the router read it. The server quotes a
 * value that reads as a number (`platform/approval-address.ts`). */
export type ApprovalSearch = Partial<
  Record<'aparelho' | 'aprovar' | 'perfil', string | number>
>

/** What the query asks to approve; nothing for half of one, or for what no
 * device of Finder writes. */
export function approvalRequest(
  search: ApprovalSearch,
): ApprovalRequest | undefined {
  const [device, code, person] = [
    search.aparelho,
    search.aprovar,
    search.perfil,
  ].map(String) as [string, string, string]
  if (!/^[0-9a-f]{16}$/.test(device)) return undefined
  if (/^ADM-[0-9A-F]{10}$/.test(code)) return { device, code }
  if (
    /^EU-[0-9A-F]{10}$/.test(code) &&
    search.perfil !== undefined &&
    /^[a-z0-9-]{1,120}$/.test(person)
  )
    return { device, code, person }
  return undefined
}
