import { Module } from '@nestjs/common'
import { MockSessionService } from './mock-session.service'

/** One session service for the mock parts that run together. */
@Module({
  providers: [MockSessionService],
  exports: [MockSessionService],
})
export class MockCoreModule {}
