/**
 * Resolution modes. No switch (a real shop): one provider per category resolved at start-up, singleton
 * providers only, no provider header read. (Per-request choice is the demo switch's, tested in its package.)
 * Two fixture commerce platforms: `remote` (commerce + search) and `local` (commerce + search + cms).
 */
import { inspect } from "./harness";

type Fixtures = typeof import("./fixtures");
type Kit = typeof import("@core/integration-kit");

describe("resolution modes", () => {
  it("switcher off: start-up resolution, singletons only, the provider header is not read", async () => {
    const o = await inspect((fx, kit) => {
      const remote = fx.inMemoryCommerce({
        id: "remote",
        also: ["search"],
        guestSession: true,
      });
      const local = fx.inMemoryCommerce({
        id: "local",
        also: ["search", "cms"],
      });
      return kit.defineConfig({ commerce: remote, search: remote, cms: local });
    });
    expect(o.ports).toEqual(["commerce:remote", "search:remote", "cms:local"]);
    // every port module was inspected, each with at least its options, vault, customer context and port
    expect(o.portModulesFound).toEqual(o.portModulesExpected);
    expect(o.checked).toBeGreaterThanOrEqual(3 * 4);
    expect(o.requestScoped).toEqual([]);
    expect(o.factoryStatic).toBe(true);
    expect(o.commerceWithLocalHeader).toBe("remote");
    expect(o.storefrontHeaders).toEqual([]);
  });
});

describe("config/shop (all mock): resolved once", () => {
  // sign-in and cart over HTTP on this config: s3-auth-swap-mock-commerce.spec.ts; its capabilities: real-config-boot.spec.ts
  it("every category the shop configures is served by the mock; no other port, no delegate", async () => {
    await jest.isolateModulesAsync(async () => {
      // the shop's real config (the test above mocked @shopin/config for its own boot)
      jest.dontMock("@shopin/config");
      const { CORE_ENV, exactEnv, boot, loaded } =
        require("./harness") as typeof import("./harness");
      exactEnv({ ...CORE_ENV });
      await boot();
      expect(loaded()).toEqual([
        "commerce:mock",
        "cms:mock",
        "psp:mock",
        "auth:mock-identity",
      ]);
    });
  });
});
