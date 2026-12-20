import { progressPercent } from '@filmes/finder/progress'

export function EstimateBar({ estimate }: { estimate: string }) {
  return (
    <progress
      aria-label={estimate}
      value={progressPercent(estimate)}
      max={100}
      className="h-2 w-full max-w-sm overflow-hidden rounded-full border-0 bg-lifted accent-brand [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:bg-lifted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-brand [&::-webkit-progress-value]:transition-[width] motion-reduce:[&::-webkit-progress-value]:transition-none"
    />
  )
}
