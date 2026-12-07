import { FLAG_REASON_LABELS, FLAG_REASONS } from '#/content/moderation-form'

/** The reasons of a Denúncia, as the choices. */
export const REASON_OPTIONS = FLAG_REASONS.map((value) => ({
  value,
  label: FLAG_REASON_LABELS[value],
}))
