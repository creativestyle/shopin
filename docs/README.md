# SHOPin docs

How the code is put together and how to change it. Each page describes what exists in this repository; where a
page names a file, that file is the source of truth.

| Page                                                        | When you need it                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [Extending SHOPin](extending.md)                            | Where your code goes: integrations, the BFF, the storefront                    |
| [Extension points](extension-points.md)                     | What integrations and forks build on, and how a change to it is made           |
| [The shop config](shop-config.md)                           | Every key and option with its default; secrets; production                     |
| [Replacing commercetools](replacing-commercetools.md)       | Moving the shop to another commerce platform, or off one                       |
| [Adding a commerce platform](adding-a-commerce-platform.md) | Writing the integration for a platform SHOPin has no package for               |
| [Swapping the sign-in](swapping-sign-in.md)                 | Using another sign-in than the commerce platform's own                         |
| [Sessions](sessions.md)                                     | How long a sign-in lasts, how it is ended on the server, several BFF instances |
| [Upgrading](upgrading.md)                                   | Taking a newer SHOPin into your shop                                           |
| [Deploying the demo](deploying-the-demo.md)                 | The hosted demo store: what each deploy needs                                  |
| [Failure modes](failure-modes.md)                           | What the shopper sees when a platform fails; retries and the breaker           |

Start with the [README](../README.md) (what SHOPin does, the first 10 minutes) and
[integrations/README.md](../integrations/README.md) (the integration packages and their boundaries).
