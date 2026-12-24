# Setup notes

<!-- Written by npm run setup from config/shop/shopin.config.ts and .env.example. Change those and run setup instead. -->

The accounts and values the configured integrations need in `.env`, as described in `.env.example`. This file is committed: no secret belongs in it.

No account of any service is needed.

## Generated keys

The keys setup generates in .env are for this machine only. Every deployment needs its own, set in the hosting platform's environment. Replacing a key signs every shopper out.
