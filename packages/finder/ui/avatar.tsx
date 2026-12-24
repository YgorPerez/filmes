// React Native Reusables' Avatar (#2748), added by `pnpm --filter
// @filmes/finder ui:add avatar`: a round image, or, while there is none or
// it fails, the fallback (her initial on `lifted`, shadcn's `accent`). It
// does not fade in, as `image.tsx` says.
import {
  Fallback as AvatarFallbackPrimitive,
  Image as AvatarImagePrimitive,
  Root as AvatarRoot,
} from '@rn-primitives/avatar'
import { cn } from '@/cn'

function Avatar({
  className,
  ...props
}: React.ComponentProps<typeof AvatarRoot>) {
  return (
    <AvatarRoot
      className={cn(
        'relative shrink-0 overflow-hidden rounded-full',
        className,
      )}
      {...props}
    />
  )
}

function AvatarImage({
  className,
  ...props
}: React.ComponentProps<typeof AvatarImagePrimitive>) {
  return (
    <AvatarImagePrimitive
      fadeDuration={0}
      className={cn('aspect-square size-full', className)}
      {...props}
    />
  )
}

function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof AvatarFallbackPrimitive>) {
  return (
    <AvatarFallbackPrimitive
      className={cn(
        'size-full items-center justify-center rounded-full bg-accent',
        className,
      )}
      {...props}
    />
  )
}

export { Avatar, AvatarFallback, AvatarImage }
