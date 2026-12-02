/**
 * The guard of `shared`: a port's shared providers live in a module of their own that sees only the port's
 * options, so one that asks for something built per request (the port's providers, TokenVault, CustomerContext)
 * cannot be built and the BFF does not start.
 */
import { CORE_ENV, exactEnv, boot, useConfig } from "./harness";

type Kit = typeof import("@core/integration-kit");

describe("shared providers", () => {
  it("a shared provider that reaches something built per request stops the BFF at start", async () => {
    await jest.isolateModulesAsync(async () => {
      const kit: Kit = require("@core/integration-kit");
      const fx: typeof import("./fixtures") = require("./fixtures");
      useConfig(() =>
        kit.defineConfig({
          commerce: fx.inMemoryCommerce({ id: "local" }),
          cms: kit.defineIntegration({
            id: "leaky",
            label: "leaky",
            description: "test fixture: a shared cache over the vault",
            ports: {
              cms: () =>
                kit.port("cms", {
                  shared: [
                    {
                      provide: "LEAKY_CACHE",
                      inject: [kit.TokenVault],
                      useFactory: (vault: unknown) => ({ vault }),
                    },
                  ],
                  inject: ["LEAKY_CACHE"],
                  useFactory: () =>
                    ({ pageService: {}, layoutService: {} }) as never,
                }),
            },
          }),
        }),
      );
      exactEnv({ ...CORE_ENV });
      await expect(boot()).rejects.toThrow(
        /can't resolve dependencies of the LEAKY_CACHE.*TokenVault.*leaky:cms:shared module/s,
      );
    });
  });
});
