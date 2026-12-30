import { Module } from '@nestjs/common'
import { ProductService } from './product.service'
import { ProductController } from './product.controller'
import { DataSourceModule } from '../../data-source/data-source.module'
import { LanguageModule } from '../../common/language/language.module'

@Module({
  imports: [DataSourceModule, LanguageModule],
  providers: [ProductService],
  controllers: [ProductController],
  exports: [ProductService],
})
export class ProductModule {}
