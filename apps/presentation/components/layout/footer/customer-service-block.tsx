import { useTranslations } from 'next-intl'
import type { FooterCustomerService } from '@core/contracts/content/layout'
import { CmsLink } from '@/features/content/cms-link'
import PhoneIcon from '../../../public/icons/phone.svg'
import ArrowRightIcon from '../../../public/icons/arrow-right.svg'

// Digits and a leading "+", without a trunk "(0)" after a country code; none below 3 digits
function toTelHref(phone: string) {
  const number = phone
    .replace(/((?:\+|\b00)[\d\s)./–-]*)\(0\)/, '$1')
    .replace(/[^\d+]/g, '')
    .replace(/(?!^)\+/g, '')
  return number.replace('+', '').length > 2 ? `tel:${number}` : undefined
}

function PhoneNumber({ phone, label }: { phone: string; label: string }) {
  const href = toTelHref(phone)
  const content = (
    <>
      <PhoneIcon
        className='size-6'
        aria-hidden='true'
      />
      <span className='text-base leading-normal font-bold'>{phone}</span>
    </>
  )
  if (!href) {
    return (
      <p className='flex w-fit items-center gap-2.5 text-gray-600'>{content}</p>
    )
  }
  return (
    <a
      href={href}
      aria-label={label}
      className='flex w-fit items-center gap-2.5 text-gray-600 transition-colors hover:text-gray-900'
    >
      {content}
    </a>
  )
}

export function CustomerServiceBlock({
  customerService,
}: {
  customerService: FooterCustomerService
}) {
  const t = useTranslations('footer')

  return (
    <div className='space-y-4'>
      {customerService.title && (
        <h3 className='text-sm leading-tight font-bold text-gray-900'>
          {customerService.title}
        </h3>
      )}
      <div className='space-y-2.5'>
        {customerService.phone && (
          <PhoneNumber
            phone={customerService.phone}
            label={t('callUs', { phone: customerService.phone })}
          />
        )}
        {customerService.hours && (
          <p className='text-sm leading-normal font-normal text-gray-600'>
            {customerService.hours}
          </p>
        )}
      </div>
      {customerService.contactUs && (
        <CmsLink
          link={customerService.contactUs}
          className='inline-flex w-fit items-center gap-2 rounded-xl border border-gray-300 bg-transparent px-4 py-3 shadow-sm transition-colors hover:border-gray-400'
        >
          <span className='text-sm leading-normal font-medium text-gray-900'>
            {customerService.contactUs.label}
          </span>
          <ArrowRightIcon
            className='size-5 text-gray-600'
            aria-hidden='true'
          />
        </CmsLink>
      )}
    </div>
  )
}
