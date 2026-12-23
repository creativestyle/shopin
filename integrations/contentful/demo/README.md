# @integrations/contentful-demo

SHOPin's Contentful demo state: the content model (pages, teasers, top bar, footer), the locales and the demo pages, top bar and footer, as one space export in [snapshot/space.json](./snapshot/space.json). It loads with [Contentful's import tool](https://github.com/contentful/contentful-import) into an empty space, so `@integrations/contentful-cms` can serve pages and layout.

The demo pages show and link to products and categories of the commercetools demo project: with the mock as commerce, their product carousels are empty and those links open the not-found page.

## Load the demo state

```bash
npm run demo-data -w @integrations/contentful-demo
```

It loads into the space and environment that `CONTENTFUL_SPACE` and `CONTENTFUL_ENVIRONMENT` in the root `.env` name.

- **Management token:** a Contentful personal access token (Settings → CMA tokens → Create personal access token; not the Delivery or Preview token). The command asks for it in a terminal without echoing it, or reads `CONTENTFUL_MANAGEMENT_ACCESS_TOKEN` for one run (`CONTENTFUL_MANAGEMENT_ACCESS_TOKEN=… npm run demo-data -w @integrations/contentful-demo`). It keeps it in memory and writes it to no file. Keep it out of the root `.env`: the BFF loads every variable of that file, and the running shop never needs it.
- **Empty space only:** when the space holds any content type or entry the snapshot did not create (a content type with the snapshot's id counts when it has a field the snapshot's lacks), the command refuses before any write and names what it found. Start from an empty space: a new environment is no help, since Contentful creates it as a copy of another. No flag overrides this.
- **Again:** running it again on a space it loaded updates the same entries; it creates no duplicates.
- **Assets:** the snapshot keeps each asset's URL on the demo space's CDN, and the import uploads from there; the files are not in the repository. The command fails when an asset did not load; running it again retries.
- **Languages:** en-US is the default locale; de-DE falls back to it, so an empty optional German field shows the English value.

## Refresh the snapshot (each release)

With `CONTENTFUL_SPACE` and `CONTENTFUL_ENVIRONMENT` pointing at the demo space:

```bash
npm run snapshot -w @integrations/contentful-demo
```

It exports the content model, the locales, and the published entries and the assets they use (read with `CONTENTFUL_ACCESS_TOKEN`, so unpublished edits stay out), writes `snapshot/space.json` and lists the content types that were added, changed or removed. Every release that changes the content model or the demo content refreshes the snapshot, and its release notes name those content type changes. Spaces adopters already run are not migrated: they apply the changes themselves.

## Preview in Contentful

Settings → Content preview → Page → Preview URL, e.g. `https://your-app.com/api/draft?secret=<NEXT_DRAFT_MODE_SECRET>&slug={entry.fields.slug}&locale={locale}`. Editors leave preview through the "Exit preview" banner (`/api/draft/exit`). See [Draft session behaviour](../../../apps/presentation/README.md#draft-session-behaviour).

## Video captions and CORS

When a Teaser Video has a captions file, the storefront requests the video and the `.vtt` file with CORS (`crossorigin="anonymous"`): browsers load cross-origin caption tracks only that way. Contentful's asset hosts (`*.ctfassets.net`) send `Access-Control-Allow-Origin: *`; another host serving video or captions must send it too, or the video fails to load.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
