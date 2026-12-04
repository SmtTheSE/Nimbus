# Nimbus share service

Gives a Nimbus report a link anyone can open (`Share > Anyone with the link`). It is a small Cloudflare Worker with a D1 database, and it runs on Cloudflare's free plan.

## It costs nothing

- Keep the Cloudflare account on the **Free** plan and **do not add a payment method**. With no card on file, Cloudflare cannot bill you.
- Going over the free limits pauses sharing until the next day. It never turns into a bill.
- Free limits: 100,000 page views a day, 100,000 new shares a day, 5 GB of reports (roughly 50,000 or more reports).
- Only D1 is used for storage. R2 asks for a card even on its free tier, so it is not used.

## Deploy it (once, about 10 minutes)

You need Node.js. Run every command from this folder (`share-service/`).

1. Make a free account at https://dash.cloudflare.com/sign-up. Skip any plan upgrade and do not add a card.
2. In the dashboard, open **Workers & Pages**. The first time, Cloudflare asks you to pick your `workers.dev` name (for example `nimbus`). Your links will look like `https://nimbus-share.<that-name>.workers.dev/r/...`.
3. Sign in from the terminal. A browser window opens; sign in there yourself.

   ```bash
   npx wrangler login
   ```

4. Create the database. Copy the `database_id` it prints into `wrangler.toml`, in place of `REPLACE_WITH_DATABASE_ID`.

   ```bash
   npx wrangler d1 create nimbus-share
   ```

5. Create the table:

   ```bash
   npx wrangler d1 execute nimbus-share --remote --file=schema.sql
   ```

6. Deploy. It prints the address, `https://nimbus-share.<your-name>.workers.dev`.

   ```bash
   npx wrangler deploy
   ```

7. Check it answers:

   ```bash
   curl https://nimbus-share.<your-name>.workers.dev/api/health
   ```

8. Put that address in `shared/share-config.ts` (`SHARE_SERVICE_URL`), bump the version, and push to main. The release workflow ships it, and the Share menu then shows "Anyone with the link".

## How it keeps people safe

- Every page is served with `Content-Security-Policy: sandbox allow-scripts`, so it runs in an isolated origin. A page cannot read or change another page, or anything else on this address.
- Pages are kept out of search engines (`X-Robots-Tag: noindex`), and each link has 8 random characters, so it cannot be guessed.
- Only Nimbus report pages are accepted, up to 1 MB. Each Nimbus install can share 50 reports a day, and each network 100 (both set in `wrangler.toml`).
- The sharer's delete token stays on their computer; the service keeps only its hash. Install keys and IP addresses are stored only as hashes too.

## Taking a page down

If someone shares something that should not be online, remove it by its link name (the part after `/r/`):

```bash
npx wrangler d1 execute nimbus-share --remote --command "DELETE FROM pages WHERE slug = 'the-link-name'"
```

## Trying it without Cloudflare

`node dev-server.mjs` runs the same Worker on this computer, with a SQLite file standing in for D1. Start Nimbus with `NIMBUS_SHARE_URL=http://127.0.0.1:8787` to share to it.

The tests in `tests/share-service.test.mjs` run the Worker against a real SQLite database, including a full share, open and turn-off from Nimbus.
