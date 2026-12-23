'use client'

import { useEffect, useState } from 'react'
import { useMutationState, useQueryClient } from '@tanstack/react-query'
import { useLocale, useTranslations } from 'next-intl'
import type { CartResponse } from '@core/contracts/cart/cart'
import { addToast } from '@/components/ui/toast'
import { cartKeys } from '@/features/cart/cart-keys'
import { useCart } from '@/features/cart/cart-use-cart'
import { PromoCodeError } from '@/features/cart/promo-code-error'
import { HttpError } from '@/lib/error-utils'
import { lineItemLabel } from '@/lib/line-item-attributes'
import {
  useBffClientMutation,
  useMutationErrorHandler,
} from '@/lib/bff/utils/mutations'
import { useRouter } from '@/lib/navigation'
import { useCheckoutService } from './use-checkout-service'
import { checkoutKeys, paymentMethodsKeys } from '../checkout-keys'
import { isStepComplete } from '../components/checkout-steps-frame/checkout-step-validation'
import { CHECKOUT_STEPS } from '../components/checkout-steps-frame/checkout-steps-config'
import { CheckoutIncompleteRefusal } from '../lib/checkout-bff-service'
import { ShippingSplitRefusal } from '../shipping-split-error'
import { QuantityAboveStockRefusal } from '../quantity-above-stock-error'
import { PaymentMethodNotOfferedRefusal } from '../payment-method-not-offered-error'

/** The step that asks for what is missing. */
const STEP_OF = {
  shippingAddress: 'shipping',
  shippingMethod: 'deliveryMethod',
  paymentMethod: 'payment',
} as const

/** What a refused payment start says the cart still lacks: undefined once it lacks nothing, or for another error. */
function useMissingText() {
  const t = useTranslations('checkout')
  const locale = useLocale()
  return (error: unknown, cart: CartResponse | null): string | undefined => {
    if (error instanceof ShippingSplitRefusal) {
      return isStepComplete('deliveryMethod', cart)
        ? undefined
        : t('shippingSplitIncomplete')
    }
    const missing =
      error instanceof CheckoutIncompleteRefusal ? error.missing : []
    const steps = missing
      .map((part) => STEP_OF[part])
      .filter((step) => !isStepComplete(step, cart))
      .map((step) => t(`steps.${step}.title`))
    return steps.length > 0
      ? t('checkoutIncomplete', {
          count: steps.length,
          steps: new Intl.ListFormat(locale).format(steps),
        })
      : undefined
  }
}

/** For the step the shopper is sent to: what the last payment start was refused for, until the cart has it. */
export function useMissingNotice(): string | undefined {
  const { cart } = useCart()
  const queryClient = useQueryClient()
  const missingText = useMissingText()
  const error = useMutationState({
    filters: { mutationKey: checkoutKeys.mutations.initiatePayment() },
    select: (mutation) => mutation.state.error,
  }).at(-1)
  const notice = cart ? missingText(error, cart) : undefined

  // A frame later, so the status region is mounted and the step has taken focus before the notice is announced
  const [shownNotice, setShownNotice] = useState<string>()
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShownNotice(notice))
    return () => cancelAnimationFrame(frame)
  }, [notice])

  // Done: forget the refusal, or undoing the step later would show it again without a new payment start
  useEffect(() => {
    if (cart && shownNotice && !notice) {
      const cache = queryClient.getMutationCache()
      const mutationKey = checkoutKeys.mutations.initiatePayment()
      cache
        .findAll({ mutationKey, status: 'error' })
        .forEach((mutation) => cache.remove(mutation))
    }
  }, [cart, shownNotice, notice, queryClient])
  return shownNotice
}

/**
 * Starts payment for the shopper's cart; a cart the BFF can no longer take payment for (404, 409) is dropped from
 * every view. 423: an earlier payment of the cart may still pay. A promo code that stopped applying: the cart is
 * read again, so the order summary shows the code with its reason and Remove. Lines above their stock: read again, so
 * each shows its stock, and the toast names them. A payment method no longer offered for the cart (its billing country
 * or total changed): back to the payment step, which says so and lists what is offered now.
 * An address, delivery or payment method missing: read again, so the checkout leads to that step, which says what is
 * missing (`useMissingNotice`).
 */
export function useInitiatePayment() {
  const { checkoutService } = useCheckoutService()
  const queryClient = useQueryClient()
  const handleError = useMutationErrorHandler()
  const t = useTranslations('checkout')
  const locale = useLocale()
  const router = useRouter()
  const missingText = useMissingText()

  const mutation = useBffClientMutation({
    mutationKey: checkoutKeys.mutations.initiatePayment(),
    errorMessage: null,
    // The step reads the refusal from the mutation, however long the shopper stays there
    gcTime: Infinity,
    mutationFn: async (): Promise<{ paymentLink: string }> => {
      return await checkoutService.initiatePayment()
    },
    onError: async (error) => {
      if (
        HttpError.hasStatusCode(error, 404) ||
        HttpError.isConflictError(error)
      ) {
        // Reset, not remove: every mounted cart view (the header's count too) asks the BFF again
        await queryClient.resetQueries({ queryKey: cartKeys.all })
        addToast({ type: 'info', children: t('orderAlreadyExists') })
        return
      }
      if (error instanceof PromoCodeError) {
        // Refetch, keeping the checkout on screen meanwhile (a reset would swap it for the loading state)
        await queryClient.invalidateQueries({ queryKey: cartKeys.all })
        addToast({ type: 'info', children: t('promoCodeNoLongerApplies') })
        return
      }
      if (error instanceof QuantityAboveStockRefusal) {
        await queryClient.invalidateQueries({ queryKey: cartKeys.all })
        // Two lines of one variant read as one name
        const names = [
          ...new Set(
            (
              queryClient.getQueryData<CartResponse | null>(cartKeys.all)
                ?.lineItems ?? []
            )
              .filter(({ id }) => error.lineItemIds.includes(id))
              .map(lineItemLabel)
          ),
        ]
        addToast({
          type: 'info',
          children:
            names.length > 0
              ? t('quantityAboveStock', {
                  items: new Intl.ListFormat(locale).format(names),
                })
              : t('quantityAboveStockUnnamed'),
        })
        return
      }
      if (error instanceof PaymentMethodNotOfferedRefusal) {
        // No toast: the payment step takes focus, which would cut it off
        await queryClient.invalidateQueries({
          queryKey: paymentMethodsKeys.all,
        })
        const payment = CHECKOUT_STEPS.find(({ id }) => id === 'payment')
        if (payment) {
          router.push(payment.route, { scroll: false })
        }
        return
      }
      if (
        error instanceof ShippingSplitRefusal ||
        error instanceof CheckoutIncompleteRefusal
      ) {
        await queryClient.invalidateQueries({ queryKey: cartKeys.all })
        const cart = queryClient.getQueryData<CartResponse | null>(cartKeys.all)
        // No toast when the cart read again leads to a step: it takes focus, which would cut it off, and says it itself
        if (!cart?.itemCount || !missingText(error, cart)) {
          addToast({ type: 'info', children: missingText(error, null) })
        }
        return
      }
      if (HttpError.hasStatusCode(error, 423)) {
        addToast({ type: 'info', children: t('paymentInProgress') })
        return
      }
      handleError(error, t('paymentInitiationError'))
    },
  })

  const handleInitiatePayment = async (): Promise<{
    paymentLink: string
  } | null> => {
    const result = await mutation.mutateAsync()
    return result.success ? result.data : null
  }

  return {
    handleInitiatePayment,
    isPending: mutation.isPending,
  }
}
