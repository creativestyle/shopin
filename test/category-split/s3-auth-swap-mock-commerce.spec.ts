/**
 * #345 criterion 13 against a real commerce integration: the shop's real config (config/shop), whose sign-in is the
 * mock identity provider, an outside provider like Auth0, over SHOPin's mock commerce, driven over HTTP like the
 * storefront. Sign-in links a mock customer, the guest cart survives it, and cart, account and order calls act
 * for the customer id in SHOPin's session: a customer id the request carries (header, query, body) is ignored.
 */
import { CORE_ENV, exactEnv, boot, http } from "./harness";

type Server = Awaited<ReturnType<typeof http>>;

/** One browser: its cookies and CSRF token, sent with every request it makes. */
function browser(server: Server) {
  const jar = new Map<string, string>();
  let csrf = "";
  const send = async (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const res = await server.fetch(path, {
      method,
      headers: {
        "content-type": "application/json",
        "accept-language": "en-US",
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(csrf ? { "x-csrf-token": csrf } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const cookie of res.cookies) {
      if (!cookie) continue;
      const at = cookie.indexOf("=");
      const value = cookie.slice(at + 1);
      if (value) jar.set(cookie.slice(0, at), value);
      else jar.delete(cookie.slice(0, at));
    }
    return res;
  };
  return {
    send,
    csrf: async () => {
      csrf = (await send("GET", "/bff/csrf/token")).body.token;
    },
    addToCart: async (body: Record<string, unknown> = {}) => {
      const search = await send(
        "GET",
        "/bff/productSearch?query=shirt&limit=1",
      );
      return send("POST", "/bff/cart/items", {
        productId: search.body.products[0].id,
        quantity: 1,
        ...body,
      });
    },
    signIn: async (email: string, password: string) => {
      const res = await send("POST", "/bff/auth/login", { email, password });
      // the signed-in session gets its own CSRF token, as the storefront fetches it
      csrf = (await send("GET", "/bff/csrf/token")).body.token;
      return res;
    },
  };
}

let server: Server;
let password: string;

/** What the payment provider confirms for a browser's cart: its total now, as the mock's pretend page sends it back. */
async function paidTotal(b: ReturnType<typeof browser>) {
  const { grandTotal } = (await b.send("GET", "/bff/cart")).body;
  return {
    amount: String(grandTotal.regularPriceInCents),
    currency: grandTotal.currency,
  };
}

beforeAll(async () => {
  // the shop's real config: mock commerce and psp, sign-in by the mock identity provider, which stands in for an
  // outside provider such as Auth0 (its own id, not commerce's: no own-platform hand-over)
  jest.dontMock("@shopin/config");
  password = "mock-password";
  exactEnv({ ...CORE_ENV });
  server = await http(await boot());
});
afterAll(() => server?.close());

describe("S3 over mock commerce: another identity provider, no commerce code changed", () => {
  it("sign-in links a mock customer; the guest cart survives; cart, account and order act for the session's customer only", async () => {
    // carol: another customer, with an order of her own
    const carol = browser(server);
    await carol.csrf();
    expect((await carol.signIn("carol@example.com", password)).status).toBe(
      200,
    );
    const carolId = (await carol.send("GET", "/bff/customer/me")).body.id;
    expect(carolId).toEqual(expect.stringMatching(/^mock-customer-/));
    const carolCart = (await carol.addToCart()).body.id;
    const carolOrder = (
      await carol.send("POST", "/bff/payment/return", {
        paymentId: carolCart,
        params: { result: "paid", ...(await paidTotal(carol)) },
      })
    ).body.orderId;
    expect(carolOrder).toEqual(expect.any(String));

    // alice: a guest cart, then sign-in through the identity provider
    const alice = browser(server);
    await alice.csrf();
    const guestCart = (await alice.addToCart()).body.id;
    expect((await alice.signIn("alice@example.com", password)).status).toBe(
      200,
    );
    const me = (await alice.send("GET", "/bff/customer/me")).body;
    expect(me.email).toBe("alice@example.com");
    expect(me.id).toEqual(expect.stringMatching(/^mock-customer-/));
    expect(me.id).not.toBe(carolId);
    // the guest cart is now the customer's cart
    expect((await alice.send("GET", "/bff/cart")).body.id).toBe(guestCart);

    // carol's customer id, supplied by alice's requests, is ignored: every call acts for alice
    const claim = { "x-customer-id": carolId, "x-customer": carolId };
    const forged = `customerId=${encodeURIComponent(carolId)}`;
    const meForged = await alice.send(
      "GET",
      `/bff/customer/me?${forged}`,
      undefined,
      claim,
    );
    expect(meForged.body.id).toBe(me.id);
    const cartForged = await alice.send(
      "GET",
      `/bff/cart?${forged}`,
      undefined,
      claim,
    );
    expect(cartForged.body.id).toBe(guestCart);
    const added = await alice.addToCart({ customerId: carolId });
    expect(added.body.id).toBe(guestCart);
    expect(added.body.id).not.toBe(carolCart);
    const ordersForged = await alice.send(
      "GET",
      `/bff/order?${forged}`,
      undefined,
      claim,
    );
    expect(ordersForged.status).toBe(200);
    expect(ordersForged.body.total).toBe(0);
    const carolOrderForged = await alice.send(
      "GET",
      `/bff/order/${carolOrder}?${forged}`,
      undefined,
      claim,
    );
    expect(carolOrderForged.status).toBe(404);

    // alice's own order: created for her and listed for her only
    const paid = await alice.send("POST", "/bff/payment/return", {
      paymentId: guestCart,
      params: { result: "paid", ...(await paidTotal(alice)) },
      customerId: carolId,
    });
    expect(paid.body).toEqual({ status: "paid", orderId: expect.any(String) });
    const own = await alice.send("GET", "/bff/order");
    expect(own.body.orders.map((o: { id: string }) => o.id)).toEqual([
      paid.body.orderId,
    ]);
    const carolsList = await carol.send("GET", "/bff/order");
    expect(carolsList.body.orders.map((o: { id: string }) => o.id)).toEqual([
      carolOrder,
    ]);
  });
  it("account flows (sign-up with e-mail confirmation, password reset) run on the mock identity provider (as on the mock before the split), not 501", async () => {
    const b = browser(server);
    await b.csrf();

    // e-mail confirmation: the token comes back instead of a mail, works once
    const resent = await b.send("POST", "/bff/auth/resend-verification-email", {
      email: "bob@example.com",
    });
    expect(resent.status).toBe(200);
    expect(resent.body).toEqual({
      success: true,
      emailToken: expect.any(String),
    });
    const confirm = () =>
      b.send("POST", "/bff/auth/confirm-email", {
        tokenValue: resent.body.emailToken,
      });
    expect((await confirm()).body).toEqual({ success: true });
    expect((await confirm()).body).toEqual({
      success: false,
      statusCode: 400,
      message: "token_invalid",
    });

    // sign-up as on main's mock: unverified, the e-mail token comes back for the verify step; no sign-in before it
    const signUp = await b.send("POST", "/bff/auth/register", {
      firstName: "Dana",
      lastName: "New",
      email: "dana@example.com",
      password: "secret-123",
      acceptTerms: true,
    });
    expect(signUp.status).toBe(200);
    expect(signUp.body).toEqual({
      success: true,
      emailToken: expect.any(String),
    });
    expect((await b.signIn("dana@example.com", "secret-123")).status).toBe(403);
    const verified = await b.send("POST", "/bff/auth/confirm-email", {
      tokenValue: signUp.body.emailToken,
    });
    expect(verified.body).toEqual({ success: true });
    expect((await b.signIn("dana@example.com", "secret-123")).status).toBe(200);
    expect((await b.send("GET", "/bff/customer/me")).body.email).toBe(
      "dana@example.com",
    );
    await b.send("POST", "/bff/auth/logout");
    await b.csrf();

    // forgot password answers success for an unknown e-mail too, with no token
    const unknown = await b.send("POST", "/bff/auth/forgot-password", {
      email: "nobody@example.com",
    });
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual({ success: true });

    // reset password: the new password signs in, the old one no longer does
    const forgot = await b.send("POST", "/bff/auth/forgot-password", {
      email: "carol@example.com",
    });
    expect(forgot.body).toEqual({
      success: true,
      passwordResetToken: expect.any(String),
    });
    const reset = await b.send("POST", "/bff/auth/reset-password", {
      tokenValue: forgot.body.passwordResetToken,
      newPassword: "new-secret-1",
    });
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ success: true });
    expect((await b.signIn("carol@example.com", password)).status).toBe(401);
    expect((await b.signIn("carol@example.com", "new-secret-1")).status).toBe(
      200,
    );
    await b.send("POST", "/bff/auth/logout");
    await b.csrf();

    // My Data (criterion 19, DQ-R23/R24): salutation and date of birth are set here and kept
    expect((await b.signIn("dana@example.com", "secret-123")).status).toBe(200);
    const profile = await b.send("PUT", "/bff/customer/me", {
      firstName: "Dana",
      lastName: "New",
      salutation: "Ms",
      dateOfBirth: "1990-05-04",
    });
    expect(profile.status).toBe(200);
    expect((await b.send("GET", "/bff/customer/me")).body).toMatchObject({
      salutation: "Ms",
      dateOfBirth: "1990-05-04",
    });

    // password change goes to the identity provider (an outside sign-in owns passwords), not 501
    const wrongPassword = await b.send("PUT", "/bff/customer/me/password", {
      currentPassword: "wrong",
      newPassword: "secret-456",
    });
    expect(wrongPassword.status).toBe(400);
    expect(wrongPassword.body.code).toBe("INVALID_CURRENT_PASSWORD");
    const changed = await b.send("PUT", "/bff/customer/me/password", {
      currentPassword: "secret-123",
      newPassword: "secret-456",
    });
    expect(changed.status).toBe(200);

    // e-mail change: the identity moves (unverified), the customer follows, the e-mail token comes back
    const taken = await b.send("PUT", "/bff/customer/me/email", {
      email: "carol@example.com",
      currentPassword: "secret-456",
    });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe("EMAIL_IN_USE");
    const moved = await b.send("PUT", "/bff/customer/me/email", {
      email: "dana.new@example.com",
      currentPassword: "secret-456",
    });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({
      customer: { email: "dana.new@example.com", isEmailVerified: false },
      emailToken: expect.any(String),
    });
    await b.send("POST", "/bff/auth/logout");
    await b.csrf();
    expect((await b.signIn("dana@example.com", "secret-456")).status).toBe(401);
    expect((await b.signIn("dana.new@example.com", "secret-456")).status).toBe(
      403,
    );
    await b.send("POST", "/bff/auth/confirm-email", {
      tokenValue: moved.body.emailToken,
    });
    expect((await b.signIn("dana.new@example.com", "secret-456")).status).toBe(
      200,
    );
    // the same customer: the link is by subject, which the e-mail change kept
    expect((await b.send("GET", "/bff/customer/me")).body).toMatchObject({
      email: "dana.new@example.com",
      salutation: "Ms",
    });
  });
});
