use laravel::cookie::EncryptCookies;
use laravel::foundation::ApplicationBuilder;
use laravel::http::middleware::{ConvertEmptyStringsToNull, TrimStrings};
use laravel::{Application, inertia};

use crate::config::proxies::Proxies;
use crate::http::middleware::{HandleInertiaRequests, end_outlived_sessions};
use crate::models::People;
use crate::routes;
use crate::support::locale;

laravel::db::migrations!(fn migrations = "database/migrations");

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(migrations())
        .with_services(|app| {
            app.instance(crate::services::embeddings::http_client());
            app.instance(crate::actions::search::semantic::Queries::default());
        })
        .with_schema(laravel::db::schema!("database/schema"))
        .with_auth(|auth, _| {
            auth.session::<People>();
        })
        .with_routing(|routing, _| {
            routing
                .web(routes::web::routes)
                .routes(routes::api::routes)
                .health("/up");
        })
        .with_middleware(|middleware, config| {
            let proxies = &config.section::<Proxies>().trusted;
            if !proxies.is_empty() {
                middleware.trust_proxies(proxies);
            }
            middleware.replace(EncryptCookies::except([locale::COOKIE]));
            middleware.replace(TrimStrings::except(["title", "body", "proposal", "reply"]));
            middleware.replace(ConvertEmptyStringsToNull::except(["title", "body"]));
            middleware.web(|web| {
                web.append(end_outlived_sessions)
                    .append(inertia::middleware(HandleInertiaRequests));
            });
        })
}

pub fn create() -> Application {
    configure().create()
}
