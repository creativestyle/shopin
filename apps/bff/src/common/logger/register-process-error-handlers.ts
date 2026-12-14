// The root .env first, so LOG_LEVEL and LOG_PRETTY_PRINT reach the process logger
import '../../shop/shop-env'
import {
  createProcessLogger,
  registerProcessErrorHandlers,
} from './process-error-handlers'

export const processLogger = createProcessLogger()
registerProcessErrorHandlers(processLogger)
