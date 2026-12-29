# Tests and helpers

Generated from the code by `npm run test-index`; never edited by hand. Read it before writing or
changing any test or helper here, and run `npm run test-index` in the same change (see
AGENTS.md). `npm run lint` fails while it is out of date.

## Journeys and smoke

### Tests

#### journeys/accessibility/accessibility.spec.ts

- **Accessibility**
  - the home page breaks no rule
  - a category page breaks no rule
  - the filter drawer, every section open and a brand searched, breaks no rule
  - an open filter dropdown breaks no rule
  - the not-found page breaks no rule
  - a product page breaks no rule
  - the cart with a line breaks no rule
  - the cart with a refused promo code breaks no rule
  - the billing step of checkout breaks no rule
  - the review step of checkout breaks no rule
  - the sign-in page breaks no rule
  - the account overview with an order breaks no rule
  - my data with errors in the e-mail form breaks no rule
  - the change-password form with an error breaks no rule
  - the address book with a default address breaks no rule
  - the order history breaks no rule
  - the detail of an order with reduced shipping breaks no rule
  - the open main menu breaks no rule
  - the open search with suggestions breaks no rule
  - the open add-to-cart sheet breaks no rule

#### journeys/accessibility/page-check.spec.ts

- **Page-level accessibility check**
  - passes the fixture page without a flaw
  - fails a pale field border, at rest only
  - fails a field drawn only by a pale underline, at rest only
  - fails a field drawn only by a pale ring, at rest only
  - fails a field with no edge or fill to show it, at rest only
  - fails a field shown only by a pale fill, at rest only
  - fails a pale placeholder, at rest only
  - fails a placeholder pale only in a focused field
  - fails a button outline pale only on hover
  - fails button text pale only on hover
  - fails a menu option with a pale outline, at rest only
  - fails a menu option whose box inside is pale, at rest only
  - fails pale text of a card under a stretched link
  - fails text over an image that is too dark for some image behind it

#### journeys/account/find-and-reorder.spec.ts

- **Find and reorder a past order**
  - customer finds an earlier order by its number and orders every line again

#### journeys/account/profile.spec.ts

- **Account: profile, addresses, password**
  - customer changes the name and sees it after a reload
  - customer moves between My Data sections, each marked as the current page and headed by one h2 under the h1
  - closing the contact data sheet with Escape puts focus back on its edit button
  - closing the contact data sheet with its close button puts focus back on its edit button
  - saving the contact data sheet puts focus back on its edit button
  - customer adds an address and finds it after a reload
  - customer edits a saved address and finds the change after a reload
  - customer makes a saved address the default shipping and billing address
  - customer deletes a saved address and it stays gone after a reload
  - customer cancels deleting an address by keyboard: focus stays in the confirmation, then returns to its delete button
  - customer deletes an address by keyboard and focus moves to the next address
  - customer closes the address edit sheet with Escape and focus returns to its edit button
  - customer changes the password and signs in with the new one
  - a password reset request reads the same for a known and an unknown e-mail
  - the password reset confirmation has its title as its one level-1 heading, focused on arrival
  - shopper sets a new password through the reset link and signs in with it

#### journeys/auth/register-sign-in.spec.ts

- **Register, sign in, guest cart kept**
  - guest registers and keeps both cart lines, before signing in and after
  - guest registers and finds both cart lines at the first sign-in on another device
  - the sign-up confirmation has its title as its one level-1 heading, focused on arrival
  - customer signs in with a guest line and keeps it beside their earlier line, a line both hold counted once
  - signing out leaves no customer lines in the cart
  - after sign-out the account and orders lead to sign-in without customer data

#### journeys/auth/sign-in-entry-points.spec.ts

- **Sign-in entry points**
  - a guest reaches sign-in through the header's account link
  - a signed-in customer reaches the account through the header's account link
  - a guest reaches sign-in from the empty cart
  - a shop without sign-in has no account link in the header
  - the empty cart of a shop without sign-in offers no sign-in

#### journeys/auth/sign-in.fault.spec.ts

- **Sign-in the BFF does not serve**
  - sign-in answering 404 says customer accounts are not available, without technical detail
  - sign-up answering 404 says customer accounts are not available, without technical detail
  - an e-mail confirmation answering 404 says customer accounts are not available, without technical detail
  - a password reset request answering 404 says customer accounts are not available, not that a link is on its way
  - a new password answering 404 says customer accounts are not available, without technical detail
  - sign-out answering 404 says customer accounts are not available, without technical detail

#### journeys/browse/browse-to-cart.spec.ts

- **Browse to cart**
  - browses from the menu to a filtered, sorted category and adds a variant to the cart
  - a discounted product shows its badge, reduced price, earlier price and 30-day lowest price
  - a product without a discount shows no discount
  - a product two categories list opens the same product page from both

#### journeys/browse/missing-feature-copy.spec.ts

- **Missing feature copy**
  - the product page shows no loyalty bonus or reserve in store
  - the phone menu links to no store locator or loyalty club
  - the sign-in page promises no points
  - the sign-up terms name no loyalty club

#### journeys/browse/sorting.spec.ts

- **Sorting**
  - the ${listing} sort menu offers exactly the orders a ${listing} supports
  - the ${listing} sort control is named with its purpose and the ${listing}'s default order

#### journeys/cart/add-to-cart.spec.ts

- **Add to cart**
  - adds the variant a product page shows when none was chosen

#### journeys/cart/cart-edit-promo-code.spec.ts

- **Cart edit and promo code**
  - changing a line quantity updates the totals
  - removing the last line shows the empty cart with a way back
  - a valid promo code adds a discount line and lowers the total
  - a promo code on the order total shows an order discount and lowers the total
  - an invalid promo code shows an error and keeps the total
  - removing a promo code takes its discount off the total

#### journeys/checkout/checkout-promo-code.spec.ts

- **Checkout promo code**
  - a promo code on shipping strikes through the shipping price in the checkout summary and lowers the total

#### journeys/checkout/guest-checkout.spec.ts

- **Guest checkout**
  - guest checks out a one-line cart and sees the order confirmation

#### journeys/checkout/multi-shipping-stock.spec.ts

- **Several delivery addresses and stock at checkout**
  - guest sends 2 pieces to one address and 1 to another, each by its own delivery method, and the confirmation shows which go where
  - customer finds each address’s delivery under it with a tracking link once shipped, and returns every piece, the one sent to the second address included, once delivered
  - two shoppers hold the last unit: the first orders it, the second is told the line is short, removes it keeping cart and checkout, and the product page shows it sold out

#### journeys/checkout/order-summary.spec.ts

- **Order summary**
  - the "more products" control goes once every line was in view and stays gone after scrolling back up
  - a product name on the order confirmation opens that product's page

#### journeys/checkout/payment-failure-retry.spec.ts

- **Payment failure**
  - guest retries a declined payment with another method and sees its confirmation
  - guest retries a declined payment with another method and gets one order

#### journeys/checkout/registered-checkout.spec.ts

- **Registered checkout**
  - signed-in customer checks out with the saved address and finds the order first in the order history

#### journeys/errors/error-states.fault.spec.ts

- **Error states: a failing backend**
  - a category whose data request fails shows a message without technical detail, and lists its products once it answers and the shopper retries
  - a category whose data request is refused shows the load-failed message without technical detail and offers no retry
  - a product whose data request is refused shows the load-failed message without technical detail and offers no retry
  - a paid payment whose order the BFF cannot place yet shows only the translated message, and is placed once it answers
  - with every BFF connection dropped a product page shows a message instead of failing, and shows the product once the BFF is back and the shopper retries
  - with the header and footer content failing the home page renders its header and the fallback footer, not the error page, and the CMS footer once the content answers

#### journeys/errors/error-states.spec.ts

- **Error states**
  - an unknown product URL shows the not-found page with status 404
  - an unknown category URL shows the not-found page with status 404
  - a sold-out variant cannot be added to the cart
  - a cart cookie of a cart that is gone gives a fresh cart without an error
  - a valid correlation id sent to the BFF comes back unchanged
  - a missing or invalid correlation id is replaced by a new one
  - a BFF error answer carries a correlation id too
  - browser code on the storefront reads the correlation id of a BFF answer

#### journeys/forms/mistyped-email.spec.ts

- **Mistyped e-mail address**
  - sign-in shows the expected format and signs nobody in
  - the billing step shows the expected format and sends no address

#### journeys/locale/language-switch.spec.ts

- **Language, store and currency switch**
  - switching the language on a category page shows the other store and its cart, and switching back the first cart
  - a deep link to a product page in the other language opens it in that language

#### journeys/privacy/storage-before-consent.spec.ts

- **Privacy**
  - a first visit stores nothing personal and no tracking id before consent

#### journeys/real-config-payment-return.spec.ts

- **Payment return**
  - a paid payment shows the order confirmation
  - a pending payment says it is being processed, then shows the confirmation
  - a failed payment returns to the payment step with a message
  - a cancelled payment returns to the payment step with a message

#### journeys/search/search.spec.ts

- **Search**
  - picks a product suggestion and lands on its product page
  - submits a term, sees the result count and opens a result
  - a synonym finds the same products as its search term
  - a search without matches offers a way back
  - picking a search word puts it in the box and suggests its products
  - Escape closes the search and keeps the shopper on the page

#### journeys/store/store-catalog.spec.ts

- **Store-specific catalog and prices**
  - a store with a Product Selection lists, finds and sells only its selection, and a store without one the product it leaves out
  - a store's tailoring shows on the product card and page, and another store shows the product's own data
  - the product page and the cart line show the store's price, and the other store's after a switch

#### journeys/wishlist/wishlist.spec.ts

- **Wishlist**
  - guest saves two products, removes the first and adds the second to the cart
  - guest saves a product, keeps it after signing in, saves a second, removes the first and adds the second to the cart

#### smoke/account-routes.spec.ts

- **Account routes**
  - overview
  - orders
  - my data
  - addresses
  - change password
  - order detail

#### smoke/checkout-routes.spec.ts

- **Checkout routes**
  - ${step} step
  - payment return
  - order complete without an order sends the shopper home

#### smoke/console-errors.spec.ts

- platform console errors
- journey console errors
- second browser's console errors

#### smoke/fault-proxy.fault.spec.ts

- **Fault proxy**
  - fails only the chosen route until reset
  - limits a fault to the given number of requests
  - holds a hanging route without answering
  - closes a dropped route without answering
  - the storefront server goes through the proxy too

#### smoke/js-budget.spec.ts

- **First-load JS budget**
  - home
  - category page
  - product page
  - cart with a line
  - checkout review step

#### smoke/no-sign-in-routes.spec.ts

- **Routes of a shop without sign-in**
  - the sign-in and account pages answer 404

#### smoke/site-urls.spec.ts

- **Site URLs per host**
  - the second listed host gets canonical URLs of its own
  - a forged x-forwarded-host keeps the default site and sends no Link header

#### smoke/storefront-routes.spec.ts

- **Storefront routes**
  - home
  - CMS page
  - category page lists products
  - product page
  - search results
  - cart
  - wishlist
  - checkout sends an empty cart back to the cart
  - sign-in
  - sign-up
  - forgot password
  - demo payment provider page
  - reset password asks for its token
  - forgot password success
  - sign-up success sends a visitor who did not register home
  - verify e-mail asks for its token

### Helpers

#### journeys/support/a11y.test.ts

- `layer(background, opacity, image)` _(this file only)_ — An element's background, at `opacity`, with or without a background image.
- `ratio(value)` _(this file only)_ — A ratio to two decimals, as the check prints it.

#### journeys/support/a11y.ts

- `EXCLUDED_RULES` _(this file only)_ — Rules the check leaves out, by axe rule id, each with its reason. The one place for them.
- `EXCLUDED_ELEMENTS` _(this file only)_ — Elements the check leaves out, by CSS selector, each with its reason. The one place for them.
- `MIN_CONTRAST`: `text`, `largeText`, `boundary` — WCAG 2.2 minimum contrast ratios: 1.4.3 for text and placeholders, 1.4.11 for the edges of controls.
- `composite(top, bottom)` — `top` painted over `bottom`.
- `painted(colour, layers)` — The colour `colour` shows on screen, painted in the first layer: each layer's background under it, each layer's opacity over it, then the white canvas. Undefined where a background image shows through.
- `contrastRatio(a, b)` — The WCAG contrast ratio of two opaque colours, from 1 to 21.
- `edgeContrast({ kind, layers, border, })` — How an edge stands out from what surrounds it: its border's contrast or, when stronger, its fill's. A field or toggle without a border of its own colour is measured by its fill; a button without one draws no outline, so undefined, as behind a background image.
- `placeholderContrast({ layers, placeholder, })` — A placeholder's contrast on its field; undefined while it is not drawn or over a background image.
- `contrastBehind({ text, stack, })` — The lowest contrast a text keeps over what lies under it: over each grey from black to white where an image does.
- `minimumFor(large)` _(this file only)_ — The minimum ratio of a text: 4.5:1, 3:1 in large text.
- `unmeasuredTextFails(text)` — Whether a text axe could not measure fails: below its minimum at worst, or measured by nothing.
- `violation(rule, help, elements)` _(this file only)_ — One violation in `state` listing `elements`, or none without any.
- `edgeViolations(readings, state)` — The edges below 3:1, as one violation in `state`.
- `placeholderViolations(readings, state)` — The placeholders below 4.5:1 (3:1 in large text), as one violation in `state`.
- `unmeasuredTextViolations(texts, state)` — The texts axe could not measure, measured here, as one violation in `state`: a text below 4.5:1 (3:1 large) at its worst over what lies under it, or one nothing measures.
- `waitForAnimations(page)` _(this file only)_ — Waits until every finite animation and transition has finished: contrast read mid-fade is wrong.
- `runAxe(page, { rules, excluded = [] })` _(this file only)_ — axe's results of `rules` (else of every WCAG 2.2 A and AA rule but text contrast and the rules that leave elements out), with `excluded` left out too.
- `asViolations(violations)` _(this file only)_ — Violations as the check lists them: rule, impact, help and the elements' selectors.
- `axeViolations(page)` _(this file only)_ — axe's violations of every WCAG 2.2 A and AA rule but text contrast, each rule leaving out the elements it exempts.
- `textContrast(page, alreadyFailing)` _(this file only)_ — axe's text contrast with the stretched links hidden: the texts below 4.5:1 (3:1 large), and the ones it could not measure, read for measuring over images. Elements failing in `alreadyFailing` are left out.
- `readUnmeasured(page, texts)` _(this file only)_ — Reads what lies under each text axe could not measure: the elements the middle of one of its lines hits below it, pointer events forced on so none is skipped. Images count as unknown colours; a pseudo-element big enough to be a background leaves the text unmeasured. Elements over the text are left out.
- `readControls(page)` _(this file only)_ — Reads the edges of shown, enabled fields, toggles and outlined buttons and the placeholders of shown, enabled fields, outside excluded elements. Marks each frame drawing a borderless field's edge with `data-a11y-frame`, so the hover pass hovers it too.
- `withForcedState(page, selector, pseudoClasses, measure)` _(this file only)_ — Runs `measure` with `pseudoClasses` forced on every element `selector` matches, then lets the page go back.
- `readAccessibilityViolations(page)` — Every WCAG 2.2 A and AA violation of the page as it is now, contrast axe does not measure included, each with its elements.
- `expectNoAccessibilityViolations(page)` — Checks the page as it is now breaks no WCAG 2.2 A or AA rule, contrast axe does not measure included; lists each violation with its elements.
- `CONTRAST_FLAWS`: `paleBorder`, `paleUnderline`, `paleRing`, `bareField`, `paleFill`, `palePlaceholder`, `palePlaceholderOnFocus`, `paleBorderOnHover`, `paleTextOnHover`, `paleMenuItemOutline`, `paleBoxInMenuItem`, `paleTextUnderStretchedLink`, `darkTextOverImage` — The check's own test data: each a flaw it must catch, as CSS laid over the contrast fixture page.
- `openContrastFixture(page, css)` — Opens a page in colours the check passes, `css` laid over them: a field with a placeholder, an outlined button, menu options outlined by themselves or by a box inside them, a card under a link stretched over it, and a text with a link wrapped over two lines on a dark panel over an image.

#### journeys/support/bff-api.ts

- `UUID_V4` — A UUID v4, the form of a BFF correlation id.
- `bffApi(request, selection, locale)`
- `signInThroughBff(api, { email, password })` — Signs the session in; a guest's cart and orders join the account.
- `listOrders(api)` — The signed-in customer's orders, newest first.
- `emptyCart(api)` — Removes every line of the session's cart; returns its id, if it has one.
- `emptyWishlist(api)` — Removes every item of the session's wishlist; returns its id, if it has one.
- `plainGet(request, route, options)` _(this file only)_ — A plain GET to a BFF route, without a session's CSRF token; `headers` are sent too.
- `bffStatus(request, route, options)` — Status of a plain GET to a BFF route, e.g. bffStatus(request, 'csrf/token').
- `bffResponse(request, route, headers)` — Status and headers (lower-case names) of a plain GET to a BFF route sent with `headers`, such as an Origin.
- `readCartLines(api)` _(this file only)_ — The session's cart lines by product, variant and quantity, in order (none without a cart).
- `cartProductIds(api)` — The product ids in the session's cart, in order (none without a cart).
- `cartLineItems(api)` — The session's cart lines by product, variant and quantity, sorted so carts filled in another order compare equal.
- `readProductId(api, path)` — The id of the product at a product page path (`/p/<slug>`, without the locale prefix), in the api's store.
- `setMockStock(api, path, availableQuantity)` — Sets the stock of the variant a mock stock fixture's page (`/p/<slug>`) shows, through the mock's back office.
- `shipMockOrder(api, orderId)` — Ships an order through the mock's back office: one delivery per address it goes to, each with a tracked parcel.
- `deliverMockOrder(api, orderId)` — Marks a shipped order delivered today through the mock's back office, so its items can be returned.
- `addToCartStatus(api, productId)` — Status of adding one piece of a product to the session's cart, as a product card does: no variant, the store's first.
- `applyDiscountCode(api, code)` — Applies a promo code to the session's cart, as the cart page's field does.
- `readPasswordResetToken(request, email)` — The token of the latest password reset mail to `email`, from the inbox only mock auth serves.
- `readGuestCartCookie(context)` — The guest cart cookie's value, as the BFF last set it; undefined without one.
- `outdateGuestCartCookie(context)` — Points the session's guest cart cookie at a cart the backend does not know, as one gone from the store; returns that id.
- `readCorrelationIdInBrowser(page, route)` — Reads the correlation id of a BFF answer from browser code on the page's origin, as the storefront's own code would.

#### journeys/support/checkout.ts

- `addProductToCart(page, href)` — Adds a product from its product page: the one at `href`, or one of the test-data category.
- `openCheckoutFromCart(page)` — Opens the cart from the add-to-cart sheet and goes on to checkout.
- `addCartLineIn(context, href)` — Adds the product at `href` in another session's browser and returns its cart line's name.
- `setProductStock(page, path, availableQuantity)` — Sets the stock of the variant a mock stock fixture's page (`path`) shows, and expires the storefront's cached pages: only an order expires them otherwise.
- `fillCartWithVariantAndQuantity(page)` — Fills an empty cart with two products: the test-data product with several variants, at another variant than its page shows and in two pieces, and one of the test-data category; returns the lines as the cart names them, and the variant picked.
- `walkGuestCheckoutToReview(page, { email, paymentMethod })` — Walks a guest from an empty cart to the review step with the test data and `paymentMethod`.
- `continueAsGuest(page)` _(this file only)_ — From checkout's entry to billing as a guest: in a shop with sign-in, by its "order as guest" choice; in one without, checkout must have gone there itself.
- `walkGuestCheckoutToPayment(page, { email })` — Walks a guest from an empty cart to the payment step with the test data, the delivery method chosen.
- `orderAsGuestToShipping(page, { email })` — On checkout's first step: goes on as a guest (continueAsGuest), fills the billing address with the test data and `email`, on to the shipping step.
- `declineThenPayWithOtherMethod(page, email)` — A guest's payment declined on the test payment page, then paid with another method: walks to review with `PAYMENT_METHOD`, is declined, checks the payment step kept the line, the total, the addresses and the delivery method, and pays with `OTHER_PAYMENT_METHOD`. Ends on the order confirmation; returns the line and total it ordered.
- `shipToBillingAddressAndReview(page, paymentMethod)` — On the shipping step: keeps "same as billing", then the test-data delivery method and `paymentMethod`, on to the review step.
- `shipToBillingAddressAndContinueToPayment(page)` _(this file only)_ — On the shipping step: keeps "same as billing", then the test-data delivery method, on to the payment step.
- `shipToTwoAddressesAndContinueToPayment(page, { email, quantities })` — On the shipping step: sends the cart's only line to two addresses, `quantities[0]` pieces to the test-data address (the billing address it starts with) and `quantities[1]` to SECOND_ADDRESS, typed in with `email`; then the test-data delivery method for the first and the other one (where the integration has one) for the second, on to the payment step. Returns the line's name, as the split form gives it.
- `choosePaymentMethodAndReview(page, paymentMethod)` — On the payment step: picks `paymentMethod` and continues to the review step.
- `ordersAfterSignIn(page, account)` — Signs the page's guest session in as `account` and lists its orders, the guest's included.
- `testDataAddress(email, address)` _(this file only)_ — The test-data address (or `address`) with `email`, as the BFF takes it.
- `saveAddress(page, email, { asDefault = false, address = TEST_DATA.address })` — Saves the test-data address (or `address`) with `email` to the signed-in customer's address book; `asDefault` makes it the default billing and shipping address.
- `prepareCheckout(page, { keepCart = false, deliveryMethod, })` — A cart with a product and every checkout step completed, ready for review; `keepCart` checks out the cart's own lines instead, `deliveryMethod` (a name) ships by that method instead of the default.
- `shippingMethodId(api, { name, splitKey })` _(this file only)_ — A delivery method the BFF offers the cart, or one address of its split (`splitKey`): the one named `name`, else the default (else the first).
- `choosePaymentMethodThroughBff(api)` _(this file only)_ — Chooses the payment service's default method (else its first) for the session's cart.
- `refuseOrderUnlessAllowed()` _(this file only)_ — Throws on a deployed stack without E2E_ALLOW_ORDERS=1, where the fixtures skip every test tagged `@places-order`.
- `placeOrderToPaymentPage(page, { keepCart = false })` — A prepared checkout placed from the review step: the shopper is on the payment integration's page. `keepCart` orders the cart's own lines instead.
- `startPaymentThroughBff(page)` — Starts the payment of the session's prepared cart on the mock payment provider, through the BFF; returns its id.
- `placeOrderThroughBff(page, { keepCart = false })` — Places an order of one product through the BFF, paid on the mock payment provider; returns its number. `keepCart` orders the cart's own lines instead.
- `placeReducedShippingOrderThroughBff(page)` — Places an order of one product through the BFF, shipped by the test-data delivery method at the price the test data's shipping promo code leaves, paid on the mock payment provider; returns the order.
- `payThroughBff(page)` _(this file only)_ — Pays the session's prepared cart on the mock payment provider, through the BFF; returns the order it places.
- `placeSplitOrderThroughBff(page, quantities)` — Places an order of one product through the BFF, `quantities[0]` pieces sent to the test-data address and `quantities[1]` to SECOND_ADDRESS, each by its default delivery method, paid on the mock payment provider.

#### journeys/support/console-errors.test.ts

- `FROM`: `page`, `location` _(this file only)_
- `logged(text, type)` _(this file only)_
- `uncaught(error)` _(this file only)_
- `reported(events)` _(this file only)_ — What the report holds after the browser sent these events.
- `summarised(tests)` _(this file only)_ — The lines of the CI summary's section on console errors, if any, for tests given as what each attempt attached.

#### journeys/support/cookies.ts

- `consentCookieValue(analytics)` _(this file only)_
- `ANALYTICS_ID_COOKIE` — The demo's analytics tag keeps its id in this cookie and clears it once the page decided the tag may not run.
- `ANALYTICS_EVENT` — The event the demo's analytics tag pushes to the data layer when it runs.
- `consentToAnalytics(context, storefrontUrl)` — Stores analytics consent and an earlier analytics id in `context`: the page then either runs the analytics tag or clears the id (the sign that it decided not to).
- `journeyStorageState(storefrontUrl, selection)`

#### journeys/support/faults.ts

- `bffRoute(route)` _(this file only)_ — Path pattern for a BFF route, e.g. bffRoute('cart/items') → ^/bff/cart/items
- `control(method, rule)` _(this file only)_
- `faultProxy`: `fail`, `drop`, `hang`, `delay`, `list`, `totalHits`, `reset`

#### journeys/support/fixtures.ts

- `MOCK_ONLY_TAG`
- `MOCK_PSP_TAG`
- `LOCAL_ONLY_TAG`
- `PLACES_ORDER_TAG`
- `SIGN_IN_TAG`
- `NO_SIGN_IN_TAG`
- `SIGNS_IN` — Whether the run's shop offers sign-in: its config has an auth line.
- `mockPspSkip(tags, psp)` — Why a `@mock-psp` test is skipped on this psp; none on the mock psp.
- `signInSkip(tags, signIn)` — Why a test is skipped in this shop: `@sign-in` without sign-in, `@no-sign-in` with it; none otherwise.
- `requireSignIn(testInfo)` _(this file only)_ — For a fixture that makes or signs in an account, before it does: fails a test without `@sign-in` (in a shop without sign-in it would fail, not skip), and skips a tagged one in a shop without sign-in. Playwright sets up the context's storage state before `tagGuard`, so the signed-in fixtures cannot leave it to that.
- `ALLOWS_ORDERS`
- `newApiContext(browser)` _(this file only)_
- `accountDetails(label)` _(this file only)_
- `logAccount(email)` _(this file only)_
- `createAccount(browser, label)` _(this file only)_ — Registers and confirms an account through the BFF.
- `signIn(browser, account)` _(this file only)_
- `blockOutsideRequests(context)` _(this file only)_ — On the local mock stack, aborts browser requests to outside hosts; the returned check fails if any were made.
- `cleanUpSession(context, testInfo)` _(this file only)_ — Empties the session's cart and wishlist on integrations that keep them, logging what it could not.
- `emptyCustomerCartFixture({ context }, use)` _(this file only)_
- `useDeviceContext(browser, device, storageState, use, testInfo)` _(this file only)_ — A second browser on the project's device, as the test's own context has it, cleaned up like the test's own.
- `test`
- `signedInTest` — Signs in (per test) as the worker's account, with an empty cart. A test that signs out ends only its own session; one that changes the account (its name, addresses, password, e-mail or order history) uses `freshAccountTest` instead.
- `freshAccountTest` — Signs in as an account of its own: for tests that change the account (name, password, e-mail, addresses, orders) or end its access.

#### journeys/support/i18n.ts

- `resolveLocale(value)` _(this file only)_
- `LOCALE` — Storefront language of the run; `E2E_LOCALE=de-DE` runs the same specs in German.
- `OTHER_LOCALE` — The storefront's other language: where a language switch from `LOCALE` goes.
- `message(key, locale)` _(this file only)_
- `t(key, values, locale)` — Text for a core/i18n key, as the storefront renders it; in `locale` once a test switched the language.
- `escapeRegExp(text)`
- `pattern(key, values, capture, locale)` _(this file only)_
- `tPattern(key, values, locale)` — Pattern for a translated text; placeholders without a value match any text.
- `tCapture(key, capture, values)` — Like tPattern(), with the placeholder `capture` as its first group.
- `localePath(path, locale)` — Locale-prefixed path, e.g. /cart → /de/cart.
- `linkPath(path, locale)` — Path with the locale's prefix, the default language's too (/en/cart): a link that names its language.

#### journeys/support/pages.ts

- `layout`: `header`, `main`, `footer`, `cartLink`, `accountLink`, `pageHeadings`, `canonical`
- `openForwardedFor(page, path, host)` — Opens a route with `x-forwarded-host` set to `host` on every request, as openRoute does, and returns the page response's headers.
- `readMatch(element, pattern, what)` _(this file only)_ — Reads the first group of `pattern` in a visible element's text: test data, not a check.
- `productLinks(scope, locale)` _(this file only)_ — Product cards' links inside `scope`, named after their product.
- `productLink(scope, name, locale)` _(this file only)_
- `pricesIn(scope)` _(this file only)_
- `productList`: `tiles`, `tile`, `pagination`, `prices`
- `readProductNames(links)` _(this file only)_ — The product names of product links, in the order the page shows them: test data, not a check.
- `productCards`: `card`, `wishlistToggle`, `addToBasket`, `image` — Product cards inside `scope` (a category, the wishlist), each an article named after its product.
- `readUniqueProductName(links, containing)` — A product name used once among the links and containing `containing` (any case), to open it by name.
- `readProductHref(link)` — The product page a product link leads to.
- `outsideInert(page)` _(this file only)_
- `mainNavigation`: `link`, `logo`, `menuButton`, `menu`, `menuEntry`, `viewAll`, `links`, `megaMenu` — The main navigation: links in the header on desktop, a menu sheet on the phone.
- `openPhoneMenu(page)` — Opens the phone menu.
- `siteFrame`: `logo`, `fallbackCopyright` — The frame around every page: the header's logo, and the copyright the footer shows without CMS data.
- `clickUntilVisible(opener, opened)` _(this file only)_ — Clicks a server-rendered opener until `opened` shows: a click before hydration does nothing.
- `openMegaMenu(page, name)` _(this file only)_ — Opens the desktop mega menu of a main-navigation entry with subcategories by hovering it.
- `openMainMenu(page, isMobile)` — Opens the main menu: the test-data entry's mega menu on desktop, the menu sheet on the phone.
- `openFromNavigation(page, name, isMobile)` — Opens a main-navigation entry with subcategories: its link on desktop, its "View all" in the phone menu.
- `languageName(locale)` _(this file only)_ — A language as the switcher names it, in its own language: English, Deutsch.
- `languageSwitcher`: `headerOpener`, `blockOpener`, `list`, `option` — The language switcher of the header (desktop) and of the Region & Language block (phone menu, footer).
- `expectStorefrontLanguage(page, locale)` — Checks the page's document language is `locale`.
- `switchLanguage(page, { from, to, path }, isMobile)` — Switches the page from `from` to `to` through the header's switcher on desktop, the menu's on the phone, and waits for `path` in `to`.
- `expectPagination(page, totalPages)` — Checks the result list's pagination shows its first page of `totalPages`, or is absent with one page.
- `startsWith(text)` _(this file only)_
- `h1(page, name)` _(this file only)_
- `categoryPage`: `sortBy`, `sortMenu`, `sortOptions`, `sortOption`, `allFilters`, `filterDrawer`, `facet`, `facetOption`, `facetOptionText`, `applyFilters`, `activeFilter`, `brandSearch`, `clearBrandSearch`, `facetDropdown`, `facetMenu`
- `openExpandedFilterDrawer(page)` — Opens the filter drawer with every section expanded: the sort order, each facet and the price range.
- `openFacetDropdown(page, facet)` — Opens a facet's dropdown in the toolbar (desktop only), by the facet's label.
- `facetOptionLabel(option)` _(this file only)_
- `applyFilter(page, { facet, option })` — Applies one facet option in the filter drawer.
- `expectFilteredList(page, { listedBefore, optionCount })` — Checks the list shows fewer products than before the filter, but some, and no more than the option counted.
- `sortLabel(option)` — A sort order's label, as the sort menu shows it.
- `openSortMenu(page)` — Opens the sort menu of a category or the search page.
- `chooseSort(page, option)` — Chooses a sort order and waits until the dropdown shows it; expectSortedByPrice() checks the list follows.
- `expectSortedByPrice(page, option)` — Checks the listed products' prices, one per tile and at least two, never go down (or up, for `price-desc`).
- `withSearchParam(name, value)` — Matches a URL whose query has this parameter value.
- `productPage`: `buyBox`, `addToBasket`, `heading`, `prices`, `details`, `image`, `optionGroups`, `option`, `soldOutMessage`, `productSoldOutMessage`, `discountBadge`, `earlierPrice`, `reducedPrice`, `lowestPriceOf30Days`
- `toCents(amount)` _(this file only)_ — An amount as the storefront prints it, in cents: USD and EUR show two fraction digits, so the digits alone are the cents.
- `amountOf(price)` _(this file only)_ — The amount of a price element's text, in cents.
- `formatPrice(priceInCents, locale)` _(this file only)_ — A price in minor units as the storefront prints it in `locale` and its store's currency, e.g. 12,34 € in de-DE.
- `expectPricesIn(prices, locale)` — Checks every price inside `prices` reads in `locale` and its store's currency, e.g. 12,34 € in de-DE.
- `expectPrice(prices, priceInCents, locale)` — Checks `prices` shows one price, of this amount in minor units, in `locale` and its store's currency.
- `expectReducedBelowEarlier(page)` — Checks the product page's reduced price is below its earlier, struck-through price.
- `pickOtherVariant(page, stock)` — Picks a variant other than the one the product page shows, through its options, and waits for the page to show it. Returns the new variant's id. Picks an option in stock, or one named out of stock with `stock: 'outOfStock'`.
- `sendsToBff(page, method, route, act)` _(this file only)_ — Runs `act` and checks the BFF answered the first request it sends (`method` to a route ending in `route`); returns that request.
- `sendsNoBffRequest(page, method, route, act)` — Runs `act` and checks it sends no request (`method` to a route ending in `route`) within NO_REQUEST_WINDOW_MS.
- `addToBasket(page, variantId, locale)` — Adds the shown variant to the cart; with `variantId`, checks the storefront asked the BFF for exactly that variant.
- `cartLines`: `all`, `product`, `quantity` — Lines of a cart shown inside `scope` (the add-to-cart sheet or the cart page), each found by its quantity control.
- `readCartLineNamesIn(scope, count)` _(this file only)_ — Checks the cart shown inside `scope` has `count` lines and returns their product names, as the cart shows them.
- `readOnlyCartLine(scope)` — The product name of the only line of the cart shown inside `scope`.
- `addToCartDialog`: `dialog`, `goToCart` — The sheet that opens after adding to the cart, titled with the cart's item count.
- `searchPopup`: `opener`, `dialog`, `input`, `suggestions`, `words`, `word`, `products`, `product` — The header search: a bar on desktop, an icon button on the phone; both open the same dialog.
- `openSearch(page, locale)` — Opens the header search.
- `typeInSearch(page, text, locale)` — Types into the open search key by key, as a shopper does.
- `submitSearch(page, term)` — Types a term into the open search and submits it with Enter.
- `searchFromHome(page, term)` — Submits a term from the home page's header search and waits for its search page.
- `chooseSearchProduct(page, name, isMobile)` — Opens a product suggestion: arrow keys and Enter on desktop, a tap on the phone.
- `readOtherSearchWord(page, typed)` — A search-word suggestion of the open search other than the typed text.
- `pickSearchWord(page, word)` — Picks a search-word suggestion and returns the product names the search answers for it.
- `expectProductLinks(scope, names)` _(this file only)_ — Checks `scope` links exactly these products, each as often as `names` holds it.
- `expectSearchProducts(page, names)` — Checks the open search suggests exactly these products.
- `searchHeading(term, count, locale)` _(this file only)_ — The search page's heading: the term and, once the search answered, its result count (any, or `count`).
- `searchPage`: `heading`, `resultHeading`, `emptyTitle`, `emptyCta`
- `notFoundPage`: `heading`
- `errorState`: `message`, `refused`, `retry`, `retrying` — What a page shows in place of content it could not load.
- `retryWithoutReload(page, faults, route, rendered)` — Delays `route` by 1 s so the retry's pending state stays visible, presses the error state's retry (again until it takes: a press before hydration does nothing), checks the retry shows it is in progress (labelled as retrying and aria-disabled), waits for `rendered`, checks focus moved to the main content, and checks the page re-rendered in place: a mark set on the document beforehand survives, which a full reload would clear.
- `expectNoTechnicalDetail(page, status)` — Checks the rendered page names no technical detail of a failure: the HTTP status, a BFF route, the error's body or a correlation id.
- `readPageHeadings(page)` — Texts of the page's level-1 headings, to recognise the page again later.
- `expectOnlyPageHeadingFocused(page, heading)` — Checks `heading` is the page's only level-1 heading and holds the focus.
- `expectHomePage(page, headings)` — Checks the shopper is on the home page, not a not-found page; with `headings`, showing exactly these.
- `expectProductPage(page, href)` — Checks the shopper is on the product page a product link led to.
- `readSearchResultCount(page, term)` — Reads the result count from the search page's heading.
- `readSearchResults(page, term)` — Reads the open search page's result count and first-page product names: test data, not a check.
- `expectNamesHoldTermNotSynonym(names, term, synonym)` — Checks every product name holds `term` and none holds `synonym` (any case), so only a product's search keywords can match the synonym.
- `expectSearchResults(page, term, { count, names })` — Checks the search page for `term` found `count` results and shows exactly these products on its first page.
- `cartPage`: `heading`, `emptyMessage`, `signIn`, `loadError`, `continueShopping`, `checkout`, `lines`, `line`, `lineQuantity`, `increaseLineQuantity`, `removeLine`, `removeLineDialog`, `confirmRemoveLine`, `prices`, `unitPrice`
- `readCartLineNames(page, count)` — Opens the cart, checks it has `count` lines and returns their product names, as the cart shows them.
- `expectCartLines(page, names)` — Opens the cart and checks it holds exactly these products, one line of one piece each.
- `summaryRowText(labelKey)` _(this file only)_ — Text of a price summary row: its label, then an amount (captured).
- `discountedShippingRowText()` _(this file only)_ — Text of the shipping row with a shipping discount: the label, the named full price, then the named reduced one.
- `summaryRow(scope, labelKey)` — A row of the price summary inside `scope` by its label key, e.g. `cart.summary.discount`.
- `amountPattern(amount)` _(this file only)_ — Pattern source of a price as the storefront prints it; without an amount, any amount (captured).
- `totalRowText(amount)` _(this file only)_ — Text of a price summary's total row; without an amount, any amount (captured).
- `summaryTotal(scope, amount)` — The total row of the price summary inside `scope`.
- `readTotal(scope)` — Reads the total of the price summary inside `scope`, to compare it with another summary's.
- `readSummaryRow(scope, labelKey)` — Reads the amount of the price summary row `labelKey` inside `scope`, in cents.
- `readSummaryAmounts(scope)` — Reads the subtotal, discount and order discount (0 without their rows) and total of the price summary inside `scope`.
- `expectSummaryAmounts(scope, amounts)` — Checks, retrying, that the price summary inside `scope` shows these amounts.
- `promoCodeSection`: `opener`, `section`, `input`, `apply`, `applied`, `remove`, `status`, `error` — The promo code field in the cart summary: an accordion, open while a code is applied.
- `removeCartLine(page, name)` — Removes the line through its confirmation.
- `applyPromoCode(page, code)` — On a cart without a code (the field starts closed): opens it and applies `code`; the outcome is left to the test.
- `wishlistPage`: `heading`, `items`, `item` — The wishlist: a product card per item, titled with the item count.
- `expectEmptyCartOffersNoSignIn(page)` — Checks the empty cart offers no sign-in, once it knows who the shopper is (it decides only then).
- `waitForBffQuery(page, route)` _(this file only)_ — Waits until React runs on the page and has asked the BFF for `route` (the end of its path): the wishlist hearts and badge ask for `/wishlist` once they mount, the empty cart for `/customer/me`.
- `saveToWishlist(page, name)` — Taps the heart of a product the page lists and waits until the wishlist holds it.
- `readWishlistNames(page, count)` — Opens the wishlist, checks it has `count` items and returns their product names, as the wishlist shows them.
- `expectWishlist(page, names)` — Opens the wishlist and checks it holds exactly these products.
- `removeFromWishlist(page, name)` — Takes a product off the open wishlist with its heart and waits for its card to go.
- `addWishlistItemToCart(page, name)` — Adds a product of the open wishlist to the cart from its card.
- `authPages`: `signInButton`, `signUpButton`, `sendResetLinkButton`, `field`, `acceptTerms`, `confirmEmail`, `emailVerified`, `passwordReset`, `accountsUnavailable`, `resetPasswordButton`
- `sendSignUpForm(page, account)` — Fills and sends the sign-up form, terms accepted.
- `register(page, account)` — Fills and sends the sign-up form and waits for the page asking to confirm the e-mail.
- `registerAndConfirm(page, account)` — Fills and sends the sign-up form, then follows the e-mail confirmation to sign-in.
- `sendSignInForm(page, { email, password })` — Fills and sends the sign-in form with an e-mail and a password.
- `signInAs(page, account)` — Fills and sends the sign-in form and waits for the account overview it leads to.
- `signOut(page)` — Signs out from the account overview and waits for the sign-in page it leads to.
- `expectSignInRequired(page, path, account)` — Opens a signed-in route and checks it sends a guest to sign-in without showing the account.
- `sendForgotPasswordForm(page, email)` — Opens the forgot-password page and sends its form for `email`.
- `requestPasswordReset(page, email)` — Sends the forgot-password form for `email` and waits for the page saying a link is on its way, with no query that could differ per address.
- `expectResetLinkMessage(page)` — Checks the forgot-password success page: the same words whether or not the address has an account.
- `sendResetPasswordForm(page, token, password)` — Opens a password reset link and sends its form with `password`.
- `resetPasswordThroughLink(page, token, password)` — Opens a password reset link, sets `password` and waits for sign-in to confirm the reset.
- `accountPages`: `overviewHeading`, `ordersHeading`, `accountsUnavailable`, `logout`, `myDataHeading`, `changePassword`, `myDataSection`, `myDataOutline`, `latestOrder`
- `openMyDataSection(page, section)` — Opens a My Data section from My Data's navigation and waits for its route.
- `expectMyDataSection(page, section)` — Checks My Data shows `section`: its content and title, its link alone marked as the current page, and the outline "My Data" then the section's heading.
- `changePasswordForm`: `field` — My Data's form that changes the password.
- `changeEmailForm`: `field`, `submit` — My Data's form that changes the e-mail address the customer signs in with.
- `contactData`: `edit`, `sheet`, `field`, `save`, `close`, `value` — My Data's contact data: a card listing the customer's details, edited in a sheet.
- `changeName(page, name)` — Changes the customer's first and last name in the contact data sheet and waits for the card to show them.
- `expectName(page, name)` — Checks the contact data card shows this first and last name.
- `savedAddressName(address)` _(this file only)_ — The name a saved address's card and buttons go by: its name and street lines.
- `savedAddressEdit(scope, address)` _(this file only)_ — A saved address's edit button inside `scope`; the page itself when it serves as a card's `has` filter.
- `addressBook`: `add`, `noAddresses`, `sheet`, `save`, `cards`, `card`, `edit`, `delete`, `removal`, `confirmDelete`, `cancelDelete`, `setDefault`, `isDefault` — My Data's address book: a card per saved address, added and edited in a sheet.
- `addSavedAddress(page, email)` — Adds the test-data address with `email` through the add sheet and waits for its card.
- `editSavedAddress(page, address, edited)` — Changes a saved address into `edited` through its edit sheet and waits for the card to show it.
- `makeDefaultAddress(page, address)` — Makes a saved address the default shipping and billing address from its card, both clicks without waiting.
- `expectDefaultAddress(page, address)` — Checks a saved address's card says it is the default shipping and billing address.
- `deleteSavedAddress(page, address)` — Deletes a saved address from its card, confirming the delete, and waits for the card to go.
- `changePassword(page, currentPassword, newPassword)` — Changes the password on My Data's password section; the storefront then signs the customer out to sign-in.
- `checkoutPages`: `step`, `activeStep`, `paymentReturnHeading`, `paymentProcessing`, `paymentPending`, `orderAsGuest`, `continueTo`, `savedAddress`, `sameAsBilling`, `deliveryMethod`, `paymentMethod`, `acceptTerms`, `buyNow`, `doneStepDetail`, `editStep`, `paymentFailedMessage`, `orderSummary`, `orderSummaryItems`, `showMoreItems`, `scrollToLastItem`, `summaryDiscountedShipping`, `summaryEarlierShipping`, `summaryReducedShipping`, `quantityAboveStockMessage`
- `shippingSplitForm`: `toggle`, `address`, `enterAddress`, `addressSheet`, `useAddress`, `quantity`, `quantities`, `setQuantity`, `deliveryMethod` — The shipping step's split over several addresses: per address, where it goes and how many of each line.
- `readSplitLineName(page)` — Reads the name the split form gives the cart's only line, from its quantity switcher for address 1.
- `expectDiscountedCheckoutShipping(page, { price, reducedPrice })` — Checks, retrying, that the checkout summary strikes through `price` and charges `reducedPrice` for shipping (cents).
- `orderCompletePage`: `heading`, `orderNumber`, `confirmation`, `summary`, `items`, `item`, `detail`, `splitAddress`
- `expectSplitAddressConfirmed(page, number, { address, deliveryMethod, itemName, quantity, })` — Checks the confirmation sends `quantity` of `itemName` to address `number`, at `address` by `deliveryMethod`.
- `expectAddressesKept(page)` — Checks the done billing and shipping steps still show the test-data address.
- `placeOrder(page)` — Accepts the terms on the review step and buys, which opens the payment page.
- `readOneLineSummary(page)` — Reads the one cart line's name and the total from the checkout summary.
- `expectOrderConfirmation(page, order)` — Checks the confirmation of a one-line order to the test-data address; returns its number.
- `readOrderNumber(page)` _(this file only)_ — Reads the order number from the confirmation's order-number line.
- `fieldName(labelKey)` _(this file only)_ — Label of a form field; the storefront marks required ones with a trailing `*`.
- `addressFieldName(key)` _(this file only)_
- `countryName(countryCode)` _(this file only)_
- `addressForm`: `field`, `country`, `countryOption` — The address form inside `scope`: its text fields by their keys under `address.form.fields`, and the country select.
- `fillAddressFields(scope, fields)` — Fills these text fields of the address form inside `scope`, by their keys under `address.form.fields`.
- `fillAddressForm(scope, email, address)` — Fills the address form inside `scope` with the test-data address (or `address`) and the e-mail.
- `expectEmailFormatError(field)` — Checks an e-mail field is marked invalid and described by the message showing the expected format.
- `readSummaryTotal(page)` _(this file only)_ — Reads the total the checkout summary shows, to compare it with the order's later.
- `orderHistoryPage`: `list`, `orders`, `order`, `viewOrder`, `orderAgain`, `filters`, `orderNumberFilter`, `searchOrders` — The account's order list, newest first; each order is named by its number.
- `filterOrdersByNumber(page, orderNumber)` — Filters the open order list by an order number and waits for the URL to carry it.
- `expectReorderedSheet(page, lines)` — Checks the cart sheet "Order again" opened says every line was added, and holds exactly these lines at these quantities.
- `expectOrderList(page, orderNumbers)` — Checks the order list shows exactly these orders, in this order.
- `orderDetailPage`: `heading`, `orderNumber`, `status`, `lines`, `line`, `earlierPrice`, `moreDetails`, `address`, `total`
- `addressInOneLine(address)` _(this file only)_ — An address as the order detail names it in one line: its lines and its country, comma-separated.
- `orderDeliveries`: `to`, `deliveries`, `item`, `trackingLink` — The order detail's deliveries, and its returns: the dialog that requests one and the items returned.
- `orderReturns`: `start`, `dialog`, `item`, `reason`, `reasonOption`, `increaseQuantity`, `submit`, `returnedItems`
- `expectDeliveryTo(page, address, { itemName, quantity })` — Checks the order detail lists one delivery to `address`, holding `quantity` of `itemName` and a tracking link.
- `requestReturn(page, itemName, quantity)` — Requests the return of `quantity` pieces of `itemName` for the reason `doesNotFit`, and waits for the dialog to close.
- `expectReturnRequested(page, itemName, quantity)` — Checks the order detail lists one returned item: `quantity` pieces of `itemName`, its return requested.
- `expectOneLineOrderDetail(page, order)` — Checks an order's detail page shows its number, its status (a new order is open), its one line, the test-data address for shipping and billing under more details, and its total.
- `authSubpages`: `resetPasswordTokenRequired`, `forgotPasswordSuccess`, `forgotPasswordSuccessDescription`, `registrationSuccess`, `verifyEmailTokenRequired`
- `setupPage`: `category`, `option` — The demo's provider switcher at /setup: one group per category, one option per installed integration.
- `demoPaymentPage`: `heading`, `payNow`, `payConfirmedLater`, `fail`, `cancel` — The mock psp's pretend provider page; its labels come from the mock's test data.
- `payOnDemoPaymentPage(page)` — Pays on the demo payment page and waits for the order confirmation route.
- `declineOnDemoPaymentPage(page)` — Declines the payment on the demo payment page and waits for the payment step.
- `pageTitle(title)` — Matches a document title of this page title: the layout's template ends it with the site name.
- `atPath(path, { query = true })` — Matches the page URL once it is at this storefront path (query string allowed unless `query: false`); /de/cart is not at /cart.
- `onOrigin(origin)` — Matches a URL on this origin (scheme, host and port), at any path; Next writes the root as the bare origin.
- `openRoute(page, path, { heading = true })` — Opens a route and checks the storefront answered it, rather than a 404 or an error page. A page without a level-1 heading passes `{ heading: false }`. Returns the response's headers.
- `expectFirstLoadJsWithinBudget(page, route, path)` — Opens `path` with the HTTP cache off, checks it stayed there, and checks the scripts that arrived before `load`, gzipped, stay within the budget of `route`.
- `findProducts(page, count)` — Opens the test-data category and returns the names and product pages of `count` products it lists, each under a name no other tile uses.
- `findProductUrls(page, count)` — Opens the test-data category and returns the product pages of `count` products it lists, each under a name no other tile uses.
- `findProductUrl(page)` — Opens the test-data category and returns the URL of a product it lists.
- `expireStorefrontCache(request)` — Expires the journey storefront's Data Cache, so its next render fetches from the BFF.
- `expectNotFound(page, path)` — Opens `path` and checks it answers 404 with the not-found page, at its own URL (not by a redirect).
- `storefrontStatus(request, path)` — Status of a storefront page fetched without a browser (only its server talks to the BFF).
- `openSetup(page)` — Opens the demo's provider switcher.
- `chooseIntegration(page, category, name)` — Chooses an integration at /setup and waits until the page, reloaded with the new selection, shows it chosen.
- `visitorSelection(context)` — The visitor's selection (the integrations cookie /setup sets); undefined on the config's defaults.
- `dataLayerEvents(page)` — The events pushed to the page's analytics data layer so far.
- `cookieValue(context, name)` — The value of a cookie of `context`, or undefined when it is not (or no longer) set.
- `openAndAwaitHeaderQueries(page, path)` — Opens a route and waits until the header, hydrated, has asked the BFF for the cart and, in a shop with sign-in, who is signed in. The open consent banner hides the headings from roles, so none is checked.
- `storedNames(page)` — The names of all the browser keeps for the open page, each after its kind: `cookie`, `localStorage` or `sessionStorage`.

#### journeys/support/run.ts

- `RUN_ID`
- `logCreated(entry)`
- `readRunLog()`
- `workerLabel()` — Worker process of the run (`main` outside a worker); unique, unlike the parallel index a restarted worker reuses.

#### journeys/support/test-data/commercetools.ts

- `COMMERCETOOLS_DATA`: `'en-US'`, `'de-DE'`

#### journeys/support/test-data/index.ts

- `TEST_DATA`
- `OTHER_TEST_DATA` — Test data of `OTHER_LOCALE`, for a test that switches the language.
- `LOCALE_TEST_DATA` — Test data of each storefront language, for a test that visits both stores.
- `storePair(is, other)` _(this file only)_ — The store whose test data `is` describes and another whose data `other` does; undefined when no two stores fit.
- `STORE_CATALOG`: `assortment`, `tailoring` — The stores of the store-specific catalog journey, as the test data names them.
- `addressLines(address)` — An address as the storefront prints it, line by line, without its country.
- `ADDRESS_LINES` — The test-data address as the storefront prints it, line by line.
- `EDITED_ADDRESS`: `streetNumber` — The test-data address with another street number, for editing a saved address.
- `SECOND_ADDRESS`: `firstName`, `streetNumber` — A second shipping address of the store, for a cart sent to two addresses: another name and street number.
- `NEW_CUSTOMER_NAME`: `firstName`, `lastName` — A name to give a customer: neither part is one an account starts with.
- `SEARCH_PREFIX` — The shortest start of the search term the search popup answers.
- `PAYMENT_METHOD` — Non-default payment method, as the mock psp (the only payment integration) labels it.
- `OTHER_PAYMENT_METHOD` — Another payment method of the mock payment service: its default.
- `INVALID_DISCOUNT_CODE` — A promo code no integration knows: the shopper's typo.
- `INVALID_EMAIL` — An e-mail address without its @: the shopper's typo.
- `TOO_SHORT_PASSWORD` — A new password shorter than any the storefront accepts.
- `FORGED_HOST` — A host no site lists, sent as x-forwarded-host the way a client could forge it.
- `CHECKOUT_STEP_PATHS` — Checkout steps by their core/i18n id (`checkout.steps.<id>.title`).
- `PLACEHOLDER_IDS`: `payment`, `order`, `token` — Ids routes only need to carry, never ones a backend must know.
- `BFF_ROUTES`: `all`, `productCollection`, `product`, `paymentReturn`, `csrfToken`, `contentHeader`, `contentFooter`, `noSuchRoute`, `signIn`, `signUp`, `confirmEmail`, `forgotPassword`, `resetPassword`, `signOut` — BFF routes a test fails through the fault proxy or reads itself; '' is every route.
- `ROUTES`: `home`, `cart`, `wishlist`, `checkout`, `signIn`, `signUp`, `forgotPassword`, `account`, `accountOrders`, `accountMyData`, `accountAddresses`, `accountChangePassword`, `category`, `cmsPage`, `browseCategory`, `discountedProduct`, `unknownProduct`, `unknownCategory`, `partlySoldOutProduct`, `lastUnitProduct`, `otherLocale`, `regularProduct`, `multiVariantProduct`, `multiVariantProductShown`, `categoriesOfSharedProduct`, `search`, `demoPayment`, `checkoutStep`, `paymentReturn`, `checkoutComplete`, `setup`, `accountOrder`, `resetPassword`, `resetPasswordLink`, `forgotPasswordSuccess`, `signUpSuccess`, `verifyEmail`, `verifyEmailLink`
- `SIGN_IN_ROUTES` — The sign-in, sign-up, password and account pages: a shop without sign-in has none of them.
- `uniqueEmail(label)` — Unique to the run, pass and worker, so no two e-mails ever collide.
- `newPassword()` — A password the storefront accepts, new on every call.
- `DEMO_INTEGRATIONS` — The demo config's integrations by the name their descriptors declare (not translated: the /setup switcher shows them as declared). Only what the demo e2e specs switch between.
- `DEMO_DEFAULTS` — Per category, the first integration the demo config names, as the BFF's capabilities report it. It configures no search.
- `MISSING_FEATURE_COPY`: `buyBox`, `menuLink`, `signUpTerms`, `signIn` — Copy of features the shop does not have (loyalty bonus, reserve in store, store locator, the loyalty club), in every storefront language: none of it may show again. Not from core/i18n, whose keys for it are gone.

#### journeys/support/test-data/mock.ts

- `MOCK_DATA`: `'en-US'`, `'de-DE'`
- `MOCK_PSP_PAGE`: `heading`, `payNow`, `payConfirmedLater`, `fail`, `cancel` — The mock psp's pretend provider page: an imitation of a foreign page, so the same in every locale.

#### console-errors.ts

- `collectConsoleErrors(context)` — Collects the context's `console.error` messages, except missing translations, and its uncaught errors; the returned function attaches them to the test's report. It fails no test: some cause errors on purpose.
- `contextWithConsoleErrors({ context }, use, testInfo)` — The `context` fixture of both suites: the test's own browser, its console errors attached at the end.
- `LOG_ERRORS` — A browser script that logs an error, a missing translation as next-intl reports it, and an uncaught error. Run it on a blank page, where the shop logs nothing; it is done once the uncaught error is thrown.
- `storageStateExpectingLoggedErrors({ storageState }, use, { attachments })` — A `storageState` fixture that checks, after the test, that its report holds the errors of `LOG_ERRORS` and not the missing translation. `context` attaches them when it ends, and it depends on `storageState`, which ends later.

## Platform

### Tests

#### specs/draft-preview/preview-iframe.spec.ts

- **Cross-origin iframe preview**
  - a preview page may be framed by the shop and the CMS's preview origins only
  - a normal page carries no framing policy
  - preview page renders draft content when loaded in a cross-origin iframe via \_\_pt param
  - framed preview keeps \_\_pt and draft content after hydration, without an exit link
  - iframe preview BFF calls carry x-next-draft-mode header
  - iframe preview with invalid token shows 404 (not live content)
  - iframe preview with expired token shows 404 (not live content)

#### specs/draft-preview/preview-token.spec.ts

- **Preview token — /api/draft HTTP flow**
  - valid secret en-US → 307 redirect to /preview/<slug>?\_\_pt=<token>
  - valid secret de-DE → 307 redirect to /de/preview/<slug>?\_\_pt=<token>
  - /api/draft renders draft content (BFF receives x-next-draft-mode header)
  - cached app route shows the banner during a draft session
  - cached app route hides the banner without a draft session
  - invalid secret → 401
  - valid secret + missing slug → 400
  - valid secret + missing locale → 400
  - slug of only slashes falls back to homepage slug
- **Direct preview page — \_\_pt URL param**
  - valid \_\_pt → preview page renders draft content
  - missing \_\_pt → 404
  - invalid \_\_pt → 404
  - expired \_\_pt → 404
  - de locale preview via \_\_pt → renders draft content in German
- **Cookie-driven preview on clean non-preview URLs**
  - active session cookie routes clean /<slug> to draft BFF call
  - active session cookie routes clean /de/<slug> to German draft BFF call
  - expired session cookie does not block a fresh ?\_\_pt= preview link
  - tampered far-future cookie is rejected — live page served, not a 404
- **\_\_pt token stripped from address bar after preview page loads**
  - URL no longer contains \_\_pt after the preview page loads
  - reload after strip still renders draft content (session cookie is active)

#### specs/isr/draft-isr-isolation.spec.ts

- **Live pages are served from ISR cache on second load**
  - live product: second request has 0 BFF calls (served from Data Cache)
  - live collection: second request has 0 BFF calls
  - German slug has a separate ISR cache entry from its English counterpart
  - live content page: second request has 0 BFF calls
- **Live BFF calls carry the correct variant header, not the draft header**
  - live product page BFF call does NOT carry x-next-draft-mode
- **Draft preview pages bypass ISR cache (force-dynamic + no-store)**
  - draft content page: every request calls BFF (no-store)
  - draft product page: every request calls BFF
  - draft collection page: every request calls BFF
  - draft product BFF calls carry x-next-draft-mode header
  - draft collection BFF calls carry x-next-draft-mode header
  - draft product renders DRAFT: prefixed title (fixture divergence visible)

#### specs/isr/stale-refresh-timeout.spec.ts

- **Refresh of a stale cached read**
  - closes its connection to a BFF that never answers

#### specs/maintenance/maintenance.spec.ts

- **Maintenance mode**
  - a page answers 503 with Retry-After and the maintenance page
  - a German page shows the maintenance page in German
  - the bypass secret opens the shop and leaves the address bar
  - a wrong bypass secret gets the maintenance page

#### specs/routing/fallback-shell.spec.ts

- **Root fallback shell on 404**
  - completely unknown path → 404 with <html>/<body>/lang
  - 404 page includes a visible heading (not a blank page)
  - nested unknown path → 404 with proper HTML document
  - unknown path under /de → 404 with html lang="de"
- **Dot-containing paths return 404, not a server error**
  - /.well-known/change-password → 404
  - /.well-known/apple-app-site-association → 404
  - dot-prefixed first segment → 404 page, not a 500 error
- **Root path behaviour**
  - GET / renders the default-locale homepage at the clean URL
  - GET /en canonicalizes to the clean root URL

#### specs/routing/locale-pages.spec.ts

- **Locale "${locale}" pages**
  - product page sets html[lang^="${locale}"] and renders correct name
  - collection page sets html[lang^="${locale}"] and renders products (not empty)
  - content page sets html[lang^="${locale}"] and renders correct title

#### specs/routing/no-sign-in.spec.ts

- **A shop without sign-in**
  - the home page links to no sign-in, sign-up or account page
  - checkout goes straight to billing, which links to no sign-in page
  - the sign-in and account pages answer 404 themselves
  - the German sign-in page answers 404 too

#### specs/variants/leaked-variant-url.spec.ts

- **Leaked ~variant URL guard**
  - ~${DEMO_DEFAULT}/en/... issues 308 to the clean path (no ~ prefix)
  - ~${DEMO_ALT}/en/... issues 308 to the clean path
  - ~default URL with alt cookie → 308 Location is still clean /en/... (not /~alt/...)
  - following the 308 redirect renders the page (address bar has no ~ prefix)
  - following a leaked alt URL also renders with clean address bar
  - ~variant with only the root path (no slug) 308-redirects to /
- **Any ~-prefixed segment 308-redirects to the clean path**
  - ~invalid value 308-redirects to the clean path
  - ~mock-set (a former data source) also 308-redirects cleanly

#### specs/variants/locale-switch-variant.spec.ts

- **Locale switch on alternative-selection page resolves correct catalog**
  - locale switch on alt-catalog product page resolves to correct localized slug
  - locale switch from alt-catalog product also works for probe slugs

#### specs/variants/malformed-cookie.spec.ts

- [malformed cookie] ${label} → page renders, default BFF header, no 500
- malformed cookie does not prevent subsequent valid cookie from working

#### specs/variants/variant-navigation.spec.ts

- **Variant header on initial page load**
  - alt cookie → cold product page BFF call carries ${DEMO_ALT}
  - default cookie → cold product page BFF call carries ${DEMO_DEFAULT}
  - no cookie → cold product page BFF call falls back to default ${DEMO_DEFAULT}
- **Variant survives SPA navigation**
  - BFF request for nav destination carries alt X-Integrations after <Link> click
- **Variant context survives on non-default locale**
  - alt cookie on German product page BFF call carries correct X-Integrations
  - default cookie on German product page BFF call carries correct X-Integrations
- **Per-variant ISR isolation**
  - same slug under different variants uses separate ISR cache entries
  - changing the integrations cookie between loads flips the BFF header

### Helpers

#### helpers/demo-selections.ts

- `pick(position)` _(this file only)_
- `DEMO_DEFAULT`
- `DEMO_ALT`

#### helpers/index.ts

- `mintPreviewToken(secret, maxAgeSec)` — Mints a valid preview token accepted by the presentation app. Mirrors the createDraftToken() logic from @core/draft-token.
- `setIntegrationsCookie(context, value, domain)` — Writes the integrations cookie in exactly the same format as the demo's /setup switcher (an encoded selection).
- `resetRequests()` — Clears the recorded requests list. Call in beforeEach.
- `getRecordedRequests()` — Returns all requests recorded since the last reset.
- `requestsFor(pathPrefix)` — Returns recorded requests whose path starts with the given prefix. Useful for asserting BFF calls for a specific resource, e.g.: requestsFor('/product/slug/blue-shirt')
- `waitForBffRequest(_page, pathPrefix, timeoutMs)` — Waits until at least one BFF request matching the path prefix has been recorded, then resolves with the matching requests.
- `revalidateBffCache()` — Flushes the Next.js in-memory Data Cache for all ISR BFF fetches by calling the /api/e2e/revalidate endpoint (revalidateTag). Safe to call from beforeAll in any spec — it is a no-op when the server is not in E2E_TEST mode.
- `buildDraftApiUrl(secret, slug, locale, baseUrl)` — Builds the URL the test should navigate to for a preview page, using the HTTP path (i.e. \_\_pt URL param — always on localhost which is HTTP).
- `buildDirectPreviewUrl(slug, locale, token, baseUrl)` — Builds a direct /preview/... URL with ?\_\_pt= for tests that don't go through /api/draft (e.g. the iframe test, or when manually minting a token).
- `framingPolicyOf(request, url)` — Who may frame the page at `url`, which must render (2xx): its Content-Security-Policy header (undefined without one).

#### helpers/maintenance.ts

- `MAINTENANCE_PAGES`: `en`, `de`, `other` — Pages of the maintenance storefront's mock BFF that render when the shop is open. `en` is the default locale, whose prefix next-intl redirects away (`localePrefix: 'as-needed'`), so its page has none and opens in English unless the browser prefers another shop language (`localeDetection: true`).
- `maintenanceHeading(page, locale)` — The maintenance page's headline in `locale`.
- `pageLanguage(page)` — The page's language tag: `<html lang>`, the one element that carries it.
- `withBypass(path, secret)` — `path` with the bypass secret, as an operator opens it once.

#### helpers/sign-in.ts

- `SIGN_IN_PAGES` — Sign-in, sign-up, password and account pages of the default language.
- `GERMAN_SIGN_IN_PAGE` — The German sign-in page: opening it keeps German for the context's later unprefixed pages, so a test opens it alone.
- `hrefsIn(html)` — The href of every link in server-rendered `html` (its markup, not the data its scripts carry).
- `isSignInPath(href)` — Whether `href` leads to a sign-in, sign-up, password or account page, in either language.

#### helpers/stale-storefront.ts

- `startStaleStorefront()` — A storefront of its own on the E2E build, in front of a BFF that can stop answering. Its clock runs a day ahead of its Data Cache, so every cached read is stale at once, and none of its timeouts is longer than 3 s.

#### fixtures.ts

- `test`

#### mock-bff/fixtures.ts

- `NAVIGATION_FIXTURE`: `items`
- `HEADER_FIXTURE`: `topBarMessages`
- `FOOTER_FIXTURE`: `sections`, `legalLinks`
- `STORE_CONFIG_FIXTURE`: `shippingCountries`, `projectCountries`, `signIn`
- `makeProductCard(id, name, slug)` _(this file only)_
- `makeDescription(value)` _(this file only)_ — One paragraph of the neutral rich text
- `makeProbeProduct(slug, dataSource, draft)`
- `makeProbeCollection(slug, dataSource, draft)`
- `makeProbeContentPage(slug, draft)`
- `makeProduct(id, name, slug, slugByLocale, draft)` _(this file only)_
- `DEFAULT_PRODUCTS`: `'blue-shirt'`, `'blaues-hemd'`
- `DEFAULT_PRODUCTS_DRAFT`: `'blue-shirt'`, `'blaues-hemd'`
- `ALT_PRODUCTS_DRAFT`: `'red-shoes'`, `'rote-schuhe'`
- `ALT_PRODUCTS`: `'red-shoes'`, `'rote-schuhe'`
- `makeCollection(slug, name, slugByLocale, draft, products)` _(this file only)_
- `DEFAULT_COLLECTIONS`: `'mens-shirts'`, `'herrenhemden'`
- `DEFAULT_COLLECTIONS_DRAFT`: `'mens-shirts'`
- `ALT_COLLECTIONS_DRAFT`: `'summer-sale'`, `'sommerschlussverkauf'`
- `ALT_COLLECTIONS`: `'summer-sale'`, `'sommerschlussverkauf'`
- `makeContentPage(slug, title, slugByLocale, draft)` _(this file only)_
- `CONTENT_PAGES`: `'homepage'`, `'startseite'`, `'about-us'`, `'ueber-uns'`, `'contact'`, `'kontakt'`
- `CONTENT_PAGES_DRAFT`: `'homepage'`, `'startseite'`, `'about-us'`, `'ueber-uns'`, `'contact'`, `'kontakt'`
