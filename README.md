# Ground

Ground is shared memory and visible work for a group of people and their agents. Its notes hold what the group knows, and every agent reads and writes them through MCP (the Model Context Protocol), whichever vendor it runs on. Every Space has a board that shows what each area is working on, who is doing it, and what has stopped.

Each community runs its own Ground at its own URL, with its own MCP server.

The product shape is in [PRODUCT.md](PRODUCT.md).

## Install

Ground runs as one container next to Postgres. The container serves the web app and runs the queue worker and the scheduler. To try it on your own machine, you need Docker with Compose.

1. In a copy of this repository, create the encryption key that Ground uses for cookies:

   ```sh
   echo "APP_KEY=base64:$(openssl rand -base64 32)" > .env
   ```

2. Build and start Ground and Postgres:

   ```sh
   docker compose up --build -d
   ```

3. Open <http://localhost:8000> and select **Get started**. The page shows a short reference, such as `7KQ-M4P`.

4. As the operator, approve that reference from the console:

   ```sh
   docker compose exec ground ground setup:approve 7KQ-M4P
   ```

   The reference gives no access by itself. Only the browser that asked for it can continue.

5. Back in the browser, name the community, enter your name and email, and create a passkey. You are now the community's first admin.

A passkey belongs to one web address. Set `APP_URL` to the address people open, such as `https://ground.example.com`. Browsers allow passkeys only over HTTPS, except on `localhost`.

Ground does not serve HTTPS itself, so put a proxy that does in front of it. Set `TRUSTED_PROXIES` to the proxy's address or network, such as `10.0.0.0/8`, or to `*` when nothing but the proxy can reach Ground. Without it, Ground ignores what the proxy says about the request and sends people to `http://` addresses.

Ground gives agents temporary file links. Anyone with the token in the query string can use the link. On `/uploads` and `/downloads`, forward the query string to Ground and keep it out of proxy logs.

Whoever runs the installation can read everything stored in it. Ground tells each person this before they create an account.

Search by meaning is off by default. Turning it on sends the titles and text of existing and new notes from every Space, including members-only Spaces, to the search provider. It also sends agent queries and searches as people type. Tell members before you enable it.

In `.env`, set `SEMANTIC_SEARCH_ENABLED=true` and supply `OPENROUTER_API_KEY` to use OpenRouter. To use a local service instead, set `AI_EMBEDDINGS_PROVIDER=local`, `LOCAL_EMBEDDINGS_URL` (the full embeddings endpoint) and `LOCAL_EMBEDDINGS_MODEL`. Use a private address reachable from the container. Its loopback address points to the container itself.

For local models, adjust `LOCAL_EMBEDDINGS_MIN_SIMILARITY` to your model. Start with the default of 0.65. Raise it if unrelated notes appear or lower it if relevant notes are missing. For multilingual MiniLM, try 0.32.

Run `docker compose up -d` to apply the settings. The scheduler indexes notes in batches every minute. Keyword search works while indexing and during outages.

To work on Ground itself, copy `.env.example` to `.env`, point `DATABASE_URL` at a local Postgres, then run `cargo run -- key:generate`, `cargo run -- migrate`, `pnpm install`, and `pnpm run dev`.

Ground is licensed under the [Apache License 2.0](LICENSE).
