// npm run check:shop-build: a storefront built on a shop config (demo off) contains none of the demo. Searches the
// build output for strings that only the demo packages contain; run after `next build`.
import {
  existsSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** Strings only demo/* code carries: package names, the notice's title and helpers, the sample tags' cookies. */
export const DEMO_MARKERS = [
  "@demo/",
  "Demo Store Notice",
  "acknowledgeDemoDisclaimer",
  "_analytics_id",
  "_mkt_id",
  "IntegrationSelector",
];

/** Every [file, marker] in `dir` (the build cache aside). A folder without a build throws: no scan passes on nothing. */
export function findDemoCode(dir) {
  if (!existsSync(join(dir, "BUILD_ID"))) {
    throw new Error(
      `No storefront build in ${dir}. Fix: build the storefront (next build) before the scan.`,
    );
  }
  const found = [];
  const walk = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const file = join(path, entry.name);
      if (entry.isSymbolicLink()) {
        // a traced package linked into the build: its name and target count, its files are elsewhere
        const link = `${relative(dir, file)} -> ${readlinkSync(file)}`;
        for (const marker of DEMO_MARKERS) {
          if (link.includes(marker)) found.push([relative(dir, file), marker]);
        }
      } else if (entry.isDirectory()) {
        if (entry.name !== "cache") walk(file);
      } else if (statSync(file).size < 50_000_000) {
        const text = readFileSync(file, "latin1");
        for (const marker of DEMO_MARKERS) {
          if (text.includes(marker)) found.push([relative(dir, file), marker]);
        }
      }
    }
  };
  walk(dir);
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const build = join(
    dirname(fileURLToPath(import.meta.url)),
    "../apps/presentation/.next",
  );
  let found;
  try {
    found = findDemoCode(build);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  if (found.length) {
    console.error(
      `The shop build contains demo code:\n${found.map(([f, m]) => `  ${f}: ${m}`).join("\n")}`,
    );
    process.exitCode = 1;
  } else {
    console.log(
      `No demo code in ${relative(process.cwd(), build)} (${DEMO_MARKERS.join(", ")})`,
    );
  }
}
