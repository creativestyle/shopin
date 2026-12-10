import './tracing'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { Logger } from 'nestjs-pino'
import { setupApiDocs } from './common/api-docs/api-docs'
import { HttpErrorFilter } from './common/filters/http-exception.filter'
import {
  CORRELATION_ID_HEADER,
  DEFAULT_CORS_METHODS,
  DEFAULT_CORS_HEADERS,
} from '@config/constants'
import cookieParser from 'cookie-parser'

async function bootstrap() {
  // Buffered until useLogger: the start-up checks' lines, logged while the app is created, come out as JSON too
  const app = await NestFactory.create(AppModule, { bufferLogs: true })

  app.useLogger(app.get(Logger))
  app.useGlobalFilters(new HttpErrorFilter())

  // Enable cookie parser middleware - required to parse cookies from requests
  app.use(cookieParser())

  const corsOrigin = process.env.FRONTEND_URL

  app.enableCors({
    origin: corsOrigin,
    credentials: true,
    methods: DEFAULT_CORS_METHODS,
    allowedHeaders: DEFAULT_CORS_HEADERS,
    exposedHeaders: [CORRELATION_ID_HEADER],
  })
  app.setGlobalPrefix('bff')
  setupApiDocs(app)
  await app.listen(process.env.PORT ?? 4000)
}
bootstrap()
