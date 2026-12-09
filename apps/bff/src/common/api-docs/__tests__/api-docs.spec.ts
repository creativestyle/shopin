import { INestApplication, Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import request from 'supertest'
import { setupApiDocs } from '../api-docs'

@Module({})
class EmptyModule {}

function setNodeEnv(env: string | undefined) {
  if (env === undefined) {
    delete process.env.NODE_ENV
  } else {
    process.env.NODE_ENV = env
  }
}

describe('setupApiDocs', () => {
  const nodeEnv = process.env.NODE_ENV
  let app: INestApplication

  async function start(env: string | undefined) {
    setNodeEnv(env)
    app = await NestFactory.create(EmptyModule, { logger: false })
    app.setGlobalPrefix('bff')
    setupApiDocs(app)
    await app.init()
    return request(app.getHttpServer())
  }

  afterEach(async () => {
    setNodeEnv(nodeEnv)
    await app?.close()
  })

  it('serves no UI and no JSON when NODE_ENV is production', async () => {
    const http = await start('production')
    expect((await http.get('/api')).status).toBe(404)
    expect((await http.get('/api-json')).status).toBe(404)
  })

  it.each([['development'], [undefined]])(
    'serves the UI and the JSON when NODE_ENV is %s',
    async (env) => {
      const http = await start(env)
      await http.get('/api').expect(200).expect('Content-Type', /html/)
      const json = await http.get('/api-json').expect(200)
      expect(json.body).toHaveProperty('openapi')
    }
  )
})
