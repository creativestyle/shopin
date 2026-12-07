import { Module } from '@nestjs/common'
import { MockInboxController } from './mock-inbox.controller'

/** Set to `true` to serve the mock inbox: for test stacks only, never a public demo. */
export const MOCK_AUTH_TEST_INBOX = 'MOCK_AUTH_TEST_INBOX'

/** Whether the env turns the inbox on: only the exact value `true`. */
export function isTestInboxOn(
  env: Record<string, string | undefined>
): boolean {
  return env[MOCK_AUTH_TEST_INBOX] === 'true'
}

@Module({ controllers: [MockInboxController] })
export class MockInboxModule {}
