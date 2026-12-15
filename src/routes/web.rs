use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::prelude::*;
use laravel::session::StartSession;

use crate::http::handlers::{
    communities, home, locale, sessions, setup_passkey_options, setup_requests, sign_in_options,
};

pub fn routes(route: &mut Router) {
    route.middleware(Authenticate).group(|route| {
        route.get("/", home::show);
        route.get("/about", communities::show);
        route.post("/sign-out", sessions::destroy);
    });

    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/setup", communities::create);
        route.post("/setup", communities::store);
        route.post("/setup/requests", setup_requests::store);
        route
            .get("/setup/request", setup_requests::show)
            .without_middleware::<StartSession>();
        route.post("/setup/passkey-options", setup_passkey_options::store);

        route.get("/sign-in", sessions::create);
        route.post("/sign-in", sessions::store);
        route.post("/sign-in/options", sign_in_options::store);
    });

    route.put("/locale", locale::update);

    route.fallback(async || laravel::abort(404));
}
