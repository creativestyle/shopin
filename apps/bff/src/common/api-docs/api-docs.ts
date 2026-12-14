import { INestApplication } from '@nestjs/common'
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger'

/** Serves the Swagger UI at /api and the document at /api-json and /api-yaml, except when NODE_ENV is production. */
export function setupApiDocs(app: INestApplication): void {
  if (process.env.NODE_ENV === 'production') {
    return
  }
  const config = new DocumentBuilder()
    .setTitle('Shopin BFF')
    .setDescription('The API description')
    .setVersion('1.0')
    .addTag('bff')
    .build()
  SwaggerModule.setup('api', app, () =>
    SwaggerModule.createDocument(app, config)
  )
}
