import {
  BadRequestException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Query,
  Redirect,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import {
  MOCK_AUTH_TEST_PROVIDER,
  TEST_PROVIDER,
  answerConsent,
  isAwaitingConsent,
} from './test-provider'

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )

// An imitation of a foreign page, so its copy is not translated
const consentPage = (state: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in - ${TEST_PROVIDER.name}</title>
<style>
body { margin: 0; font: 16px/1.5 system-ui, sans-serif; color: #111827; background: #f9fafb; }
main { max-width: 28rem; margin: 4rem auto; padding: 2rem; background: #fff; border: 1px solid #d1d5db; border-radius: 0.5rem; }
h1 { margin: 0 0 0.5rem; font-size: 1.5rem; }
form { display: flex; flex-direction: column; gap: 1rem; }
label { display: block; font-weight: 600; }
input[type=email], input[type=text] { box-sizing: border-box; width: 100%; min-height: 2.75rem; padding: 0 0.75rem; font: inherit; border: 1px solid #6b7280; border-radius: 0.375rem; }
.check { display: flex; gap: 0.5rem; align-items: center; }
.check input { width: 1.5rem; height: 1.5rem; }
.check label { font-weight: 400; }
button { min-height: 2.75rem; font: inherit; font-weight: 600; border-radius: 9999px; border: 2px solid #111827; background: #fff; color: #111827; cursor: pointer; }
button.primary { background: #111827; color: #fff; }
:focus-visible { outline: 3px solid #1d4ed8; outline-offset: 2px; }
</style>
</head>
<body>
<main>
<h1>${TEST_PROVIDER.name}</h1>
<p>A pretend social provider for tests: choose who signs in to the shop.</p>
<form method="get" action="authorize">
<input type="hidden" name="state" value="${escapeHtml(state)}">
<div><label for="email">E-mail address</label><input id="email" name="email" type="email" required autocomplete="email"></div>
<div><label for="firstName">First name</label><input id="firstName" name="firstName" type="text" value="Test" autocomplete="given-name"></div>
<div><label for="lastName">Last name</label><input id="lastName" name="lastName" type="text" value="Shopper" autocomplete="family-name"></div>
<div class="check"><input id="verified" name="verified" type="checkbox" value="true" checked><label for="verified">The provider has verified this e-mail address</label></div>
<button class="primary" type="submit">Continue</button>
<button type="submit" name="cancel" value="true" formnovalidate>Cancel</button>
</form>
</main>
</body>
</html>
`

/** The test provider's consent page and its answer; served only with MOCK_AUTH_TEST_PROVIDER=true. */
@Controller('mock-auth/social')
export class MockSocialConsentController {
  constructor(private readonly config: ConfigService) {}

  @Get('consent')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  consent(@Query('state') state?: string): string {
    this.requireOffered()
    if (!state || !isAwaitingConsent(state)) {
      throw new BadRequestException('No sign-in waits for consent')
    }
    return consentPage(state)
  }

  @Get('authorize')
  @Header('Cache-Control', 'no-store')
  @Redirect()
  authorize(
    @Query()
    query: {
      state?: string
      email?: string
      verified?: string
      firstName?: string
      lastName?: string
      cancel?: string
    }
  ): { url: string; statusCode: number } {
    this.requireOffered()
    const email = query.email?.trim()
    const back =
      query.state &&
      (query.cancel === 'true'
        ? answerConsent(query.state, 'cancelled')
        : email && /^[^\s@]+@[^\s@]+$/.test(email)
          ? answerConsent(query.state, {
              email,
              emailVerified: query.verified === 'true',
              firstName: query.firstName?.trim() || undefined,
              lastName: query.lastName?.trim() || undefined,
            })
          : undefined)
    if (!back) {
      throw new BadRequestException(
        'No sign-in waits for consent, or no e-mail address was given'
      )
    }
    return { url: back, statusCode: 302 }
  }

  private requireOffered() {
    // Anyone could sign in as anyone here, so only the exact value true serves it
    if (this.config.get<string>(MOCK_AUTH_TEST_PROVIDER) !== 'true') {
      throw new NotFoundException()
    }
  }
}
