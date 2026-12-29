import type { INestApplication } from '@nestjs/common'
import { ServiceUnavailableException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { HttpAdapterHost } from '@nestjs/core'
import { Test } from '@nestjs/testing'
import { HealthController } from '../health.controller'

describe('HealthController ready', () => {
  let app: INestApplication

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: ConfigService, useValue: new ConfigService() }],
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

describe('HealthController shutdown delay', () => {
  const withDelay = (value: string) =>
    new HealthController(
      {} as HttpAdapterHost,
      new ConfigService({ BFF_SHUTDOWN_DELAY_MS: value })
    )

  it.each(['', '0', '15000', '2147483647'])('accepts "%s"', (value) => {
    expect(() => withDelay(value)).not.toThrow()
  })

  // Above the last value setTimeout fires after 1 ms
  it.each([' ', '-1', '1.5', '10s', '2147483648'])('refuses "%s"', (value) => {
    expect(() => withDelay(value)).toThrow('BFF_SHUTDOWN_DELAY_MS')
  })
})
