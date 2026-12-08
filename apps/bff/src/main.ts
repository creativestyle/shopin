// First: a throw while the modules below load gets the fatal log line too
import { processLogger } from './common/logger/register-process-error-handlers'
import { logFatal } from './common/logger/process-error-handlers'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { Logger } from 'nestjs-pino'
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger'
import { HttpErrorFilter } from './common/filters/http-exception.filter'
import {
  CORRELATION_ID_HEADER,
  DEFAULT_CORS_METHODS,
  DEFAULT_CORS_HEADERS,
} from '@config/constants'
import cookieParser from 'cookie-parser'

async function bootstrap() {
  // Buffered until useLogger: the start-up checks' lines, logged while the app is created, come out as JSON too
  // abortOnError: false rejects into the catch below instead of exiting before the fatal line
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    abortOnError: false,
  })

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
  const config = new DocumentBuilder()
    .setTitle('Shopin BFF')
    .setDescription('The API description')
    .setVersion('1.0')
    .addTag('bff')
    .build()
  app.setGlobalPrefix('bff')
  const documentFactory = () => SwaggerModule.createDocument(app, config)
  SwaggerModule.setup('api', app, documentFactory)
  await app.listen(process.env.PORT ?? 4000)
}
bootstrap().catch((error: unknown) =>
  logFatal(processLogger, 'BFF failed to start', error)
)
