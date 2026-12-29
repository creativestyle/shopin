import { type ClassValue, clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

const twMerge = extendTailwindMerge<'focus-ring'>({
  extend: {
    classGroups: {
      // The focus ring utilities of app/globals.css replace each other
      'focus-ring': ['focus-ring', 'focus-ring-inset', 'focus-ring-overlay'],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
