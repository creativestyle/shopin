// npm run check:cached-routes: the home and content page routes are still set up for the page cache (ISR): generated
// on their first request, not forced to render per request. Reads the build's prerender manifest; run after
// `next build`. It cannot see a request-time read (headers(), cookies(), searchParams) in a page or layout: the build
// renders none of these pages, so such a read shows at runtime, as a 500, which the ISR specs catch.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** The home page and the content pages (the CMS catch-all). */
export const CACHED_ROUTES = [
  "/[variant]/[locale]",
  "/[variant]/[locale]/[...page]",
];

/**
 * Each route of `routes` the build in `dir` does not set up for the page cache, with the reason. A route the build renders
 * per request has no prerender entry; one with `fallback: false` would 404 every path not generated at build time.
 */
export function findUncachedRoutes(dir, routes = CACHED_ROUTES) {
  const manifest = join(dir, "prerender-manifest.json");
  if (!existsSync(manifest)) {
    throw new Error(
      `No storefront build in ${dir}. Fix: build the storefront (next build) before the check.`,
    );
  }
  const { dynamicRoutes } = JSON.parse(readFileSync(manifest, "utf8"));
  return routes.flatMap((route) => {
    const entry = dynamicRoutes[route];
    if (!entry) {
      return [[route, "rendered per request (dynamic)"]];
    }
    if (entry.fallback !== null) {
      return [[route, "not generated on its first request (fallback)"]];
    }
    return [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const build = join(
    dirname(fileURLToPath(import.meta.url)),
    "../apps/presentation/.next",
  );
  let uncached;
  try {
    uncached = findUncachedRoutes(build);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  if (uncached.length) {
    console.error(
      `Routes the build no longer sets up for the page cache:\n${uncached.map(([r, why]) => `  ${r}: ${why}`).join("\n")}\n` +
        "Fix: keep generateStaticParams in the page, and no dynamic = 'force-dynamic' or revalidate = 0 in it or " +
        "its layouts.",
    );
    process.exitCode = 1;
  } else {
    console.log(
      `Set up for the page cache, generated on first request, in ${relative(process.cwd(), build)}: ${CACHED_ROUTES.join(", ")}`,
    );
  }
}
