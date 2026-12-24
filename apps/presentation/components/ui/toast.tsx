'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { toast as sonnerToast } from 'sonner'
import { cva } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import InfoIcon from '@/public/icons/info.svg'
import CheckmarkIcon from '@/public/icons/checkmark.svg'
import CloseIcon from '@/public/icons/close.svg'
import NotificationIcon from '@/public/icons/notification.svg'
import { Button } from './button'
import { useToasterMessage } from './toaster'

interface ToastProps {
  id?: string | number
  type?: 'info' | 'infoLight' | 'success' | 'error' | 'warning'
  duration?: number
  /** Announce assertively (role="alert"). Defaults to true for the error type. */
  critical?: boolean
  withIcon?: boolean
  withCloseButton?: boolean
  onDismiss?: () => void
  onAutoClose?: () => void
  className?: string
}

const toastConfig: Record<
  NonNullable<ToastProps['type']>,
  {
    icon: React.ComponentType<React.SVGProps<SVGSVGElement>>
    iconColorClass: string
    variantClass: string
  }
> = {
  info: {
    icon: InfoIcon,
    iconColorClass: 'text-[#0EA5E9]',
    variantClass: 'bg-[#E0F2FE] text-[#374151] ring-1 ring-[#374151]/20',
  },
  infoLight: {
    icon: InfoIcon,
    iconColorClass: 'text-[#374151]',
    variantClass:
      'bg-[#FFFFFF] text-[#374151] ring-1 ring-[#374151]/20 [[data-sonner-toaster=true]_&]:shadow-sm',
  },
  success: {
    icon: CheckmarkIcon,
    iconColorClass: 'text-[#22C55E]',
    variantClass: 'bg-[#DCFCE7] text-[#374151] ring-1 ring-[#374151]/20',
  },
  error: {
    icon: CloseIcon,
    iconColorClass: 'text-[#EF4444]',
    variantClass: 'bg-[#FECACA] text-[#374151] ring-1 ring-[#374151]/20',
  },
  warning: {
    icon: NotificationIcon,
    iconColorClass: 'text-[#F97316]',
    variantClass: 'bg-[#FFEDD5] text-[#374151] ring-1 ring-[#374151]/20',
  },
}

let shownMessages = 0

function addToast({ children, ...toast }: React.PropsWithChildren<ToastProps>) {
  if (!children) {
    return null
  }

  let autoClosed = false
  const shown = ++shownMessages
  return sonnerToast.custom(
    (id) => (
      <Toast
        // A new key each time: a message shown again under its id starts its time and announcement over
        key={shown}
        id={id}
        {...toast}
        duration={toast.duration ?? (toast.type === 'error' ? 15000 : 7000)}
        onAutoClose={() => {
          autoClosed = true
          toast.onAutoClose?.()
        }}
      >
        {children}
      </Toast>
    ),
    {
      ...(toast.id ? { id: toast.id } : {}),
      // The Toast times itself out: sonner's timer runs on while a message has focus
      duration: Infinity,
      onDismiss: () => {
        if (!autoClosed) {
          toast.onDismiss?.()
        }
      },
    }
  )
}

function dismissToastById(id: string | number) {
  return sonnerToast.dismiss(id)
}

function dismissAllToasts() {
  return sonnerToast.dismiss()
}

const types = cva(
  'flex w-full items-center gap-3 rounded-lg p-4 sm:max-w-96 sm:min-w-50',
  {
    variants: {
      type: Object.fromEntries(
        Object.entries(toastConfig).map(([key, config]) => [
          key,
          config.variantClass,
        ])
      ),
    },
    defaultVariants: {
      type: 'info',
    },
  }
)

function Toast({
  type = 'info',
  id,
  duration,
  critical,
  withIcon = true,
  withCloseButton = true,
  onAutoClose,
  className,
  children,
}: React.PropsWithChildren<ToastProps>) {
  const t = useTranslations('common')
  const { icon: IconComponent, iconColorClass } = toastConfig[type ?? 'info']
  // Errors interrupt the screen reader, everything else waits its turn
  const isCritical = critical ?? type === 'error'
  const rootRef = React.useRef<HTMLDivElement>(null)
  const textRef = React.useRef<HTMLDivElement>(null)
  const message = useToasterMessage({
    id,
    duration,
    assertive: isCritical,
    onAutoClose,
    rootRef,
    textRef,
    content: children,
  })
  // A Toast on the page announces itself; the Toaster announces the ones it shows
  const liveRegion = message
    ? {}
    : ({
        'role': isCritical ? 'alert' : 'status',
        'aria-live': isCritical ? 'assertive' : 'polite',
        'aria-atomic': true,
      } as const)

  return (
    <div
      ref={rootRef}
      className={cn(
        types({ type }),
        // sonner's list item takes the focus: the message shows it
        message && 'in-focus-visible:ring-2 in-focus-visible:ring-gray-950',
        className
      )}
    >
      <div className='flex flex-1 items-center'>
        <div className='flex w-full items-center gap-3 text-sm/[1.6] font-normal not-italic'>
          {withIcon && (
            <IconComponent
              className={cn('size-6 shrink-0', iconColorClass)}
              aria-hidden='true'
            />
          )}
          <div>
            <div
              ref={textRef}
              {...liveRegion}
            >
              {children}
            </div>
            {message?.shortcutHint && (
              // The region's name tells screen readers the same
              <p
                aria-hidden='true'
                className={cn('text-xs', message.shortcutHidden && 'invisible')}
              >
                {t('messages.shortcutHint', {
                  shortcut: message.shortcutHint,
                })}
              </p>
            )}
          </div>
        </div>
      </div>
      {withCloseButton && (
        <Button
          variant='tertiary'
          scheme='black'
          size='icon-sm'
          aria-label={t('close')}
          onClick={message?.close ?? (() => sonnerToast.dismiss(id))}
        >
          <CloseIcon
            className='size-5 shrink-0'
            aria-hidden='true'
          />
        </Button>
      )}
    </div>
  )
}

export { addToast, dismissToastById, dismissAllToasts, Toast }
