import {
  Module,
  MiddlewareConsumer,
  NestModule,
  OnApplicationShutdown,
} from '@nestjs/common'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { ThrottlerModule } from '@nestjs/throttler'
import { APP_GUARD } from '@nestjs/core'
import { LoggerModule } from 'nestjs-pino'
import { ProductModule } from './features/product/product.module'
import { ProductCollectionModule } from './features/product-collection/product-collection.module'
import { ProductSearchModule } from './features/product-search/product-search.module'
import { NavigationModule } from './features/navigation/navigation.module'
import { DataSourceModule } from './data-source/data-source.module'
import { I18nModule } from './features/i18n/i18n.module'
import { LanguageModule } from './common/language/language.module'
import { LanguageHeaderMiddleware } from './common/language/language-header.middleware'
import { AuthModule } from './features/auth/auth.module'
import { CustomerModule } from './features/customer/customer.module'
import { CsrfModule } from './features/csrf/csrf.module'
import { CartModule } from './features/cart/cart.module'
import { PaymentModule } from './features/payment/payment.module'
import { OrderModule } from './features/order/order.module'
import { StorageModule } from './common/storage/storage.module'
import { TokenManagementModule } from './common/token-management/token-management.module'
import { StoreConfigModule } from './features/store-config/store-config.module'
import { CapabilitiesModule } from './features/capabilities/capabilities.module'
import { WishlistModule } from './features/wishlist/wishlist.module'
import { HealthModule } from './features/health/health.module'
import { createThrottlerOptions } from './common/throttler/throttler.config'
import { OptionalThrottlerGuard } from './common/throttler/throttler'
import { createLoggerConfig } from './common'
import { AuthLoggingModule } from './common/auth-logging'
import { ContentModule } from './features/content/content.module'
import { serves } from './shop/shop'
import { shutdownTracing } from './tracing'

@Module({
  imports: [
    // The root .env is already in process.env: shop/shop-env.ts loads it before the shop is resolved
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
    // main.ts registers the request logger before the body parsers; this only binds its req.log
    LoggerModule.forRoot({ ...createLoggerConfig(), useExisting: true }),
    AuthLoggingModule,
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: createThrottlerOptions,
    }),
    StorageModule,
    DataSourceModule,
    ProductModule,
    ProductCollectionModule,
    ProductSearchModule,
    NavigationModule,
    I18nModule,
    LanguageModule,
    CsrfModule,
    TokenManagementModule,
    CustomerModule,
    CartModule,
    OrderModule,
    StoreConfigModule,
    CapabilitiesModule,
    WishlistModule,
    HealthModule,
    // A category the shop config leaves out mounts no routes
    ...(serves('auth') ? [AuthModule] : []),
    ...(serves('psp') ? [PaymentModule] : []),
    ...(serves('cms') ? [ContentModule] : []),
  ],
  controllers: [],
  providers: [{ provide: APP_GUARD, useClass: OptionalThrottlerGuard }],
})
export class AppModule implements NestModule, OnApplicationShutdown {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(LanguageHeaderMiddleware).forRoutes('*')
  }

  // After the server closed: the spans of its last requests are queued, not yet exported
  async onApplicationShutdown() {
    await shutdownTracing?.()
  }
}
