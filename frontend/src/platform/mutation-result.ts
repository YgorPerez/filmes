export type Result =
  | { to: string; status?: never; message?: never; value?: never }
  | { status: number; message?: string; to?: never; value?: never }
export const destination = (to: string): Result => ({ to })
export const rejected = (message: string, status: number): Result => ({
  message,
  status,
})
export const isResult = (value: object | null): value is Result =>
  value !== null && ('to' in value || 'status' in value)
