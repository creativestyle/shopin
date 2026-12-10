import {
  CanActivate,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

/**
 * Refuses the route while MAINTENANCE_MODE is true. Read once, when the BFF starts: a value other than true, false
 * or empty stops the start, naming the variable. List it in the module's providers so it is built at start.
 */
@Injectable()
export class MaintenanceGuard implements CanActivate {
  private readonly on: boolean

  constructor(config: ConfigService) {
    const value = config.get<string>('MAINTENANCE_MODE') ?? ''
    const normalized = value.trim().toLowerCase()
    if (!['true', 'false', ''].includes(normalized)) {
      throw new Error(
        `MAINTENANCE_MODE must be true, false or empty, not "${value}"`
      )
    }
    this.on = normalized === 'true'
  }

  canActivate(): boolean {
    if (this.on) {
      throw new ServiceUnavailableException('The shop is in maintenance')
    }
    return true
  }
}
