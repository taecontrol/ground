use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::Throttle;
use laravel::prelude::*;

use crate::http::handlers::{communities, home, sessions, setup_passkey_options, setup_requests, sign_in_options};
use crate::http::middleware::close_finished_setup;

pub fn routes(route: &mut Router) {
    route.middleware(Authenticate).group(|route| {
        route.get("/", home::show);
        route.get("/about", communities::show);
        route.post("/sign-out", sessions::destroy);
    });

    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.middleware(close_finished_setup).group(|route| {
            route.get("/setup", communities::create);
            route.post("/setup", communities::store);
            route.post("/setup/requests", setup_requests::store);
            route.get("/setup/request", setup_requests::show);
            route.post("/setup/passkey-options", setup_passkey_options::store);
        });

        route.get("/sign-in", sessions::create);
        route.post("/sign-in", sessions::store);
        route
            .post("/sign-in/options", sign_in_options::store)
            .middleware(Throttle::per_minute(30).bucket("sign-in-options"));
    });

    route.fallback(async || laravel::abort(404));
}
