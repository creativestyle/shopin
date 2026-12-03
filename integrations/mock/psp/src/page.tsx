// The pretend provider's page, the default export of `./page`: npm run setup routes it at /demo/payment/<payment id>
// (a generated route file the shop does not keep, which puts it in the page's <main>). Classes the shop's own
// components use, since Tailwind does not scan this package. An imitation of a foreign page, so its copy is not translated.

const CHOICES = [
  { result: 'paid', label: 'Pay now', primary: true },
  { result: 'pending', label: 'Pay, confirmed later' },
  { result: 'failed', label: 'Simulate failed payment' },
  { result: 'cancelled', label: 'Cancel payment' },
] as const

export default async function PaymentPage({
  params,
}: {
  params: Promise<{ locale: string; paymentId: string }>
}) {
  const { locale, paymentId } = await params
  const back = (result: string) =>
    `/${locale}/checkout/payment/return?${new URLSearchParams({ paymentId, result })}`

  return (
    <div className='flex w-full flex-1 items-center justify-center px-4 py-16'>
      <div className='w-full max-w-md rounded-lg border border-gray-200 bg-white p-8 shadow-sm'>
        <h1 className='mb-2 text-center text-2xl font-bold text-gray-950'>
          Demo Payment Provider
        </h1>
        <p className='mb-6 text-center text-sm text-gray-600'>
          A demo payment page: choose how the payment ends.
        </p>
        <ul className='flex flex-col gap-4'>
          {CHOICES.map((choice) => (
            <li key={choice.result}>
              <a
                href={back(choice.result)}
                className={`inline-flex h-12 w-full items-center justify-center rounded-full px-8 text-sm font-bold outline-none focus-visible:ring-2 focus-visible:ring-current ${
                  'primary' in choice
                    ? 'bg-rose-700 text-white hover:bg-rose-600'
                    : 'border-2 border-gray-950 bg-white text-gray-950 hover:bg-gray-50'
                }`}
              >
                {choice.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
