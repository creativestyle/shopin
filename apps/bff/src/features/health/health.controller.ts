import type { Server } from 'node:http'
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common'
import { HttpAdapterHost } from '@nestjs/core'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'

/** For the host's checks. Calls no platform: an outage there must not take every instance out of the router. */
@ApiTags('health')
@Controller()
// Both named: plain @SkipThrottle() marks a secure route for OptionalThrottlerGuard, which then applies that limit
@SkipThrottle({ default: true, secure: true })
export class HealthController {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  @Get('health')
  @ApiOperation({ summary: 'The process is alive' })
  health() {
    return { status: 'ok' }
  }

  @Get('ready')
  @ApiOperation({ summary: 'This instance takes requests' })
  ready() {
    // Node's own state: set by listen, cleared as soon as a stop signal closes the server
    const server: Server = this.adapterHost.httpAdapter.getHttpServer()
    if (!server.listening) {
      throw new ServiceUnavailableException()
    }
    return { status: 'ready' }
  }
}
