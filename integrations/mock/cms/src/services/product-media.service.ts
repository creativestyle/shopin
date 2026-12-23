import { Injectable } from '@nestjs/common'
import { getProductMedia } from './content/mock-product-media'

@Injectable()
export class ProductMediaService {
  async getProductMedia(productId: string) {
    return getProductMedia(productId)
  }
}
