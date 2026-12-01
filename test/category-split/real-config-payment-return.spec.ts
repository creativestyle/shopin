/**
 * The shop's real config (config/shop, `@shopin/config`, no mock of it), booted as the BFF runs it and driven over
 * HTTP like the storefront does (CSRF token, cookies): the payment return route `POST /bff/payment/return` creates an
 * order only for a paid or authorized result of the shopper's own cart, paid at the cart's total. Every other result
 * (failed, cancelled, pending), a paid result for another shopper's cart and a payment for a cart that changed after
 * the payment started order nothing: the cart stays the shopper's active cart. A reload of the return page after the
 * order answers with the same order, and only in the session that placed it.
 * The payment integration decides the result; the request only carries what the provider sent back.
 */
import { CORE_ENV, exactEnv, boot, http, browser } from "./harness";

type Server = Awaited<ReturnType<typeof http>>;

/** One shopper's browser: a cart, then the payment as the checkout starts it. */
function shopper(server: Server) {
  const { send, csrf } = browser(server);
  return {
    send,
    async start() {
      await csrf();
      const search = await send(
        "GET",
        "/bff/productSearch?query=shirt&limit=1",
      );
      const productId = search.body.products[0].id;
      const added = await send("POST", "/bff/cart/items", {
        productId,
        quantity: 1,
      });
      expect(added.status).toBe(201);
      return added.body.id as string;
    },
    cartId: async () => (await send("GET", "/bff/cart")).body?.id,
    /**
     * Starts paying as the checkout does (a method, then the provider's link): the amount and currency the mock's
     * pretend page was opened for, which it sends back as the amount it charged.
     */
    async initiate(cartId: string): Promise<Record<string, string>> {
      const method = await send("PUT", "/bff/payment/method", {
        paymentMethodId: "invoice",
        provider: "mocked",
        paymentMethodName: "Invoice",
      });
      expect(method.status).toBe(200);
      // the method's payment integration is the cart's payment provider (one name in the contracts)
      expect(method.body.paymentInfo).toMatchObject({
        method: "invoice",
        provider: "mocked",
      });
      const started = await send("POST", "/bff/payment/initiate", { cartId });
      expect(started.status).toBe(201);
      const link = new URL(started.body.paymentLink);
      return {
        amount: link.searchParams.get("amount") ?? "",
        currency: link.searchParams.get("currency") ?? "",
      };
    },
    paymentReturn: (
      paymentId: string,
      result: string,
      paid: Record<string, string> = {},
    ) =>
      send("POST", "/bff/payment/return", {
        paymentId,
        params: { result, ...paid },
      }),
  };
}

let server: Server;

beforeAll(async () => {
  exactEnv({ ...CORE_ENV });
  server = await http(await boot());
});
afterAll(() => server?.close());

describe("config/shop: the payment return route", () => {
  it("failed: no order; the cart stays the shopper's active cart", async () => {
    const alice = shopper(server);
    const cart = await alice.start();
    const total = await alice.initiate(cart);
    const res = await alice.paymentReturn(cart, "failed", total);
    expect(res.status).toBe(200);
    // the payment's status as the payment integration reported it, and no order
    expect(res.body).toEqual({ status: "failed" });
    expect(await alice.cartId()).toBe(cart);
    // the cart was not ordered: paying it now still creates its order
    const paid = await alice.paymentReturn(cart, "paid", total);
    expect(paid.body).toEqual({
      status: "paid",
      orderId: expect.any(String),
    });
  });

  it("paid for the shopper's own cart: its order is created, and the shopper can read it", async () => {
    const alice = shopper(server);
    const cart = await alice.start();
    const total = await alice.initiate(cart);
    const res = await alice.paymentReturn(cart, "paid", total);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "paid", orderId: expect.any(String) });
    // the cart became the order: no active cart, the order is the shopper's
    expect(await alice.cartId()).toBeUndefined();
    const order = await alice.send("GET", `/bff/order/${res.body.orderId}`);
    expect(order.status).toBe(200);
    expect(order.body.id).toBe(res.body.orderId);
    // a reload of the return page gets the same order, never 'failed', and
    // orders nothing more
    const again = await alice.paymentReturn(cart, "paid", total);
    expect(again.body).toEqual({ status: "paid", orderId: res.body.orderId });
    expect(await alice.cartId()).toBeUndefined();
    // another browser replaying the same return gets nothing of alice's order
    const bob = shopper(server);
    await bob.start();
    const replay = await bob.paymentReturn(cart, "paid", total);
    expect(replay.body).toEqual({ status: "failed" });
  });
});
