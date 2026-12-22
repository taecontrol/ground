# Ground

[Ground](https://ground.taecontrol.com) is a self-hosted app where people and their agents share notes and track work. Write down a decision, then turn the same note into a card and assign it to a person or an agent.

Organize notes into Spaces by team or project. Each Space has a board that shows who is working on what. Agents connect through the Model Context Protocol (MCP) or the HTTP API. You choose which Spaces each of your agents can read or write in.

Read the official documentation in [English](https://ground.taecontrol.com/docs) or [Spanish](https://ground.taecontrol.com/es/docs).

## Install

To try [Ground 0.2.0 Beta](https://github.com/taecontrol/ground/releases/tag/v0.2.0) locally, you need Git, OpenSSL and Docker with Compose. For a shared installation, read [Run Ground on a server](#run-ground-on-a-server) before you start.

1. Download the release and create the cookie encryption key. Keep the same key across restarts.

   ```sh
   git clone --branch v0.2.0 https://github.com/taecontrol/ground.git
   cd ground
   test -e .env || echo "APP_KEY=base64:$(openssl rand -base64 32)" > .env
   ```

2. Start Ground and Postgres. Wait for Postgres to be healthy and Ground to be running.

   ```sh
   docker compose up --build -d
   docker compose ps
   ```

3. Open <http://localhost:8000> and select **Get started**. Keep the tab open. You have one hour to approve the reference it shows, such as `7KQ-M4P`.

4. In the project directory, replace `7KQ-M4P` with the reference in your browser and approve it.

   ```sh
   docker compose exec ground ground setup:approve 7KQ-M4P
   ```

   The reference gives no access by itself. Only the browser that asked for it can continue.

5. Back in the browser, name the community, enter your name and email, and create a passkey. You are now the community's first admin.

## Run Ground on a server

A passkey belongs to one web address. Before you start the services, set `APP_URL` in `.env` to the address people will use, such as `https://ground.example.com`. Open that address in step 3. Browsers allow passkeys only over HTTPS, except on `localhost`.

Ground does not serve HTTPS itself, so put a proxy that does in front of it. Set `TRUSTED_PROXIES` to the proxy's address or network, such as `10.0.0.0/8`, or to `*` when nothing but the proxy can reach Ground. Without it, Ground ignores what the proxy says about the request and sends people to `http://` addresses.

Ground gives agents temporary file links. Anyone with the token in the query string can use the link. On `/uploads` and `/downloads`, forward the query string to Ground and keep it out of proxy logs.

Whoever runs the installation can read everything stored in it. Ground tells each person this before they create an account.

## Search by meaning

Search by meaning is available on `main`. Ground 0.2.0 Beta uses keyword search.

Search by meaning is off by default. Turning it on sends the titles and text of existing and new notes from every Space, including members-only Spaces, to the search provider. It also sends agent queries and searches as people type. Tell members before you enable it.

In `.env`, set `SEMANTIC_SEARCH_ENABLED=true` and supply `OPENROUTER_API_KEY` to use OpenRouter. To use a local service instead, set `AI_EMBEDDINGS_PROVIDER=local`, `LOCAL_EMBEDDINGS_URL` (the full embeddings endpoint) and `LOCAL_EMBEDDINGS_MODEL`. Use a private address reachable from the container. Its loopback address points to the container itself.

For local models, adjust `LOCAL_EMBEDDINGS_MIN_SIMILARITY` to your model. Start with the default of 0.65. Raise it if unrelated notes appear or lower it if relevant notes are missing. For multilingual MiniLM, try 0.32.

Run `docker compose up -d` to apply the settings. The scheduler indexes notes in batches every minute. Keyword search works while indexing and during outages.

## Development

Read [PRODUCT.md](PRODUCT.md) for what Ground does and why. In a fresh checkout, copy `.env.example` to `.env`, point `DATABASE_URL` at a local Postgres, then run `cargo run -- key:generate`, `cargo run -- migrate`, `pnpm install`, and `pnpm run dev`.

Ground is licensed under the [Apache License 2.0](LICENSE).
