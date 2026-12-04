import { Module } from '@nestjs/common'
import { MockInboxController } from './mock-inbox.controller'

/** Set to `true` to serve the mock inbox: for test stacks only, never a public demo. */
export const MOCK_AUTH_TEST_INBOX = 'MOCK_AUTH_TEST_INBOX'

@Module({ controllers: [MockInboxController] })
export class MockInboxModule {}
