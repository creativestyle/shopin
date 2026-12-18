import {
  CanActivate,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { readMaintenanceMode } from '@config/constants'

/**
 * Refuses the route while MAINTENANCE_MODE is true. Read once, when the BFF starts: a value other than true, false
 * or empty stops the start, naming the variable. List it in the module's providers so it is built at start.
 */
@Injectable()
export class MaintenanceGuard implements CanActivate {
  private readonly on: boolean

  constructor(config: ConfigService) {
    this.on = readMaintenanceMode(config.get<string>('MAINTENANCE_MODE'))
  }

  canActivate(): boolean {
    if (this.on) {
      throw new ServiceUnavailableException('The shop is in maintenance')
    }
    return true
  }
}
