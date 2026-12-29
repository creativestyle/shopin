import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center lord-of-the-focus-ring rounded-sm text-xs/[1.6] font-bold whitespace-nowrap',
  {
    variants: {
      variant: {
        green: 'bg-green-700 text-white',
        blue: 'bg-blue-700 text-white',
        orange: 'bg-orange-700 text-white',
        red: 'bg-red-700 text-white',
        gray: 'bg-gray-200 text-gray-700',
        yellow: 'bg-yellow-500 text-gray-900',
      },
      size: {
        small: 'px-1',
        medium: 'px-2 py-1',
      },
    },
    defaultVariants: {
      variant: 'green',
      size: 'medium',
    },
  }
)

type BadgeProps = React.ComponentProps<'span'> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }

function Badge({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: BadgeProps) {
  if (asChild) {
    return (
      <Slot
        data-slot='badge'
        className={cn(badgeVariants({ variant, size }), className)}
        {...(props as any)}
      />
    )
  }

  return (
    <span
      data-slot='badge'
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants, type BadgeProps }
