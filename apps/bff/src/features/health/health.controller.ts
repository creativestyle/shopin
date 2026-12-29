import type { Server } from 'node:http'
import { setTimeout } from 'node:timers/promises'
import type { BeforeApplicationShutdown } from '@nestjs/common'
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { HttpAdapterHost } from '@nestjs/core'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { z } from 'zod'

// Whole milliseconds, empty is 0. int32: above it setTimeout fires after 1 ms
const ShutdownDelaySchema = z
  .string()
  .regex(/^\d*$/)
  .transform(Number)
  .pipe(z.int32())

/** For the host's checks. Calls no platform: an outage there must not take every instance out of the router. */
@ApiTags('health')
@Controller()
// Both named: plain @SkipThrottle() marks a secure route for OptionalThrottlerGuard, which then applies that limit
@SkipThrottle({ default: true, secure: true })
export class HealthController implements BeforeApplicationShutdown {
  private readonly shutdownDelay: number
  private stopping = false

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    config: ConfigService
  ) {
    const value = config.get<string>('BFF_SHUTDOWN_DELAY_MS') ?? ''
    const delay = ShutdownDelaySchema.safeParse(value)
    if (!delay.success) {
      throw new Error(
        `BFF_SHUTDOWN_DELAY_MS must be a whole number from 0 to 2147483647 or empty, not "${value}"`
      )
    }
    this.shutdownDelay = delay.data
  }

  /** Nest closes the server only after this: a router that polls sees the 503 while requests are still served. */
  async beforeApplicationShutdown() {
    this.stopping = true
    await setTimeout(this.shutdownDelay)
  }

  @Get('health')
  @ApiOperation({ summary: 'The process is alive' })
  health() {
    return { status: 'ok' }
  }

  @Get('ready')
  @ApiOperation({ summary: 'This instance takes requests' })
  ready() {
    // `listening` is Node's own state: set by listen, cleared once the server closes
    const server: Server = this.adapterHost.httpAdapter.getHttpServer()
    if (this.stopping || !server.listening) {
      throw new ServiceUnavailableException()
    }
    return { status: 'ready' }
  }
}
