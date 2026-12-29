'use client'

import { useRouter } from '@/lib/navigation'
import { ForgotPasswordForm } from '@/features/auth/auth-forgot-password-form'

/**
 * Renders ForgotPasswordForm and redirects on success. Page owns the redirect destination.
 */
export function ForgotPasswordFormWithRedirect() {
  const router = useRouter()

  const onSuccess = () => {
    router.push('/forgot-password/success')
  }

  return <ForgotPasswordForm onSuccess={onSuccess} />
}
