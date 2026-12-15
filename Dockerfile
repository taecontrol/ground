FROM rust:1-trixie AS server
WORKDIR /app
COPY Cargo.toml Cargo.lock build.rs ./
COPY .cargo .cargo
COPY src src
COPY database database
RUN cargo build --release --locked && cp target/release/ground /usr/local/bin/ground

FROM node:24-trixie-slim AS assets
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY vite.config.ts tsconfig.json ./
COPY resources resources
COPY public public
RUN pnpm run build

FROM debian:trixie-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --create-home --home-dir /app ground
WORKDIR /app
COPY --from=server /usr/local/bin/ground /usr/local/bin/ground
COPY --from=assets /app/public public
COPY resources/views resources/views
COPY docker/entrypoint.sh /usr/local/bin/entrypoint
RUN mkdir -p storage && chown ground:ground storage
USER ground
ENV APP_ENV=production \
    APP_DEBUG=false \
    SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8000
EXPOSE 8000
VOLUME /app/storage
ENTRYPOINT ["entrypoint"]
