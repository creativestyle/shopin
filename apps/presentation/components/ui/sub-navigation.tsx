import * as React from 'react'
import { HorizontalScroller } from './horizontal-scroller'
import { Link } from '@/lib/navigation'
import { cn } from '@/lib/utils'

/** Links between the pages of one section, drawn like tabs; scrolls sideways when they do not fit. */
function SubNavigation({
  className,
  children,
  ...props
}: React.ComponentProps<'nav'>) {
  return (
    <nav
      data-slot='sub-navigation'
      className={className}
      {...props}
    >
      <HorizontalScroller className='border-b border-gray-200'>
        <ul className='relative z-10 inline-flex w-fit min-w-full items-center gap-4 lg:min-w-0 lg:gap-8'>
          {children}
        </ul>
      </HorizontalScroller>
    </nav>
  )
}

/** A SubNavigation item; `current` marks the page being shown. */
function SubNavigationLink({
  current = false,
  className,
  ...props
}: React.ComponentProps<typeof Link> & { current?: boolean }) {
  return (
    <li>
      <Link
        data-slot='sub-navigation-link'
        aria-current={current ? 'page' : undefined}
        // Inset: the scrolling list clips above and below; the padding keeps the ring off the text, -z-1 the underline under it
        className={cn(
          'relative flex items-center px-2 py-3 font-bold whitespace-nowrap text-gray-500 transition-colors outline-none after:absolute after:bottom-0 after:left-0 after:-z-1 after:h-0 after:w-full after:bg-gray-400 after:transition-all after:duration-250 hover:after:h-0.5 focus-visible:!text-primary focus-visible:focus-ring-inset',
          'aria-[current=page]:text-gray-950 aria-[current=page]:after:h-1 aria-[current=page]:after:bg-primary',
          className
        )}
        {...props}
      />
    </li>
  )
}

export { SubNavigation, SubNavigationLink }
