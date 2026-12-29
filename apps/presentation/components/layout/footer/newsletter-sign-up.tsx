'use client'

import { useTranslations } from 'next-intl'
import { Button } from '../../ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog'
import ArrowRightIcon from '../../../public/icons/arrow-right.svg'

/** The newsletter CTA: until the sign-up form exists (#198) it opens a dialog saying sign-up isn't online yet. */
export function NewsletterSignUp({ label }: { label: string }) {
  const t = useTranslations('footer.newsletterDialog')
  const tCommon = useTranslations('common')

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button className='mx-auto w-full md:w-auto'>
          <span className='text-sm font-bold'>{label}</span>
          <ArrowRightIcon
            className='ml-2 size-5'
            aria-hidden='true'
          />
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className='md:max-w-120'
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
        </DialogHeader>
        <DialogBody tabIndex={-1}>
          <DialogDescription className='mb-0'>{t('text')}</DialogDescription>
        </DialogBody>
        <DialogFooter className='flex justify-end'>
          <DialogClose asChild>
            <Button
              variant='secondary'
              scheme='black'
            >
              {tCommon('close')}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
