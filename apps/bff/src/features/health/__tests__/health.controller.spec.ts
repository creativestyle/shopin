import type { INestApplication } from '@nestjs/common'
import { ServiceUnavailableException } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { HealthController } from '../health.controller'

describe('HealthController ready', () => {
  let app: INestApplication

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [HealthController],
    }).compile()
    app = module.createNestApplication()
    await app.init()
  })
  afterEach(() => app.close())

  it('is not ready before the server listens', () => {
    expect(() => app.get(HealthController).ready()).toThrow(
      ServiceUnavailableException
    )
  })

  it('is ready while the server listens, and not once it closes', async () => {
    const controller = app.get(HealthController)
    await app.listen(0)
    expect(controller.ready()).toEqual({ status: 'ready' })

    await app.close()
    expect(() => controller.ready()).toThrow(ServiceUnavailableException)
  })
})
