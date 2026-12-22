import { z } from 'zod'

/** Translation key of the invalid e-mail message, with an example of the format. */
export const EMAIL_INVALID_MESSAGE = 'common.errors.emailInvalid'

/** E-mail check shared by every form with an e-mail field. */
export const EmailSchema = z.email(EMAIL_INVALID_MESSAGE)
