import { useTranslations } from 'next-intl'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'

/** The product's attributes under their groups' headings, below the h2 of the section they are in. */
export function ProductAttributes({
  groups,
}: {
  groups: NonNullable<ProductDetailsResponse['attributeGroups']>
}) {
  const t = useTranslations('common')

  return (
    <div className='flex flex-col gap-6'>
      {groups.map(({ key, label, attributes }) => (
        <div key={key}>
          <h3 className='mb-2 font-semibold text-gray-950'>{label}</h3>
          <dl className='divide-y divide-gray-200'>
            {attributes.map(({ name, label, value }) => (
              <div
                key={name}
                className='grid grid-cols-2 gap-4 py-2'
              >
                <dt className='text-gray-700'>{label}</dt>
                <dd className='min-w-0 wrap-break-word text-gray-950'>
                  {typeof value === 'string' ? value : t(value ? 'yes' : 'no')}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  )
}
