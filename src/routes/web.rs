use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::Throttle;
use laravel::prelude::*;

use crate::http::handlers::{
    account, admins, communities, confirmation_options, confirmations, home, invites, join_passkey_options, joins,
    pairing_links, pairing_passkey_options, pairings, passkey_options, passkeys, people, recoveries,
    recovery_passkey_options, recovery_requests, sessions, setup_passkey_options, setup_requests, sign_in_options,
};
use crate::http::middleware::close_finished_setup;

pub fn routes(route: &mut Router) {
    route.middleware(Authenticate).group(|route| {
        route.get("/", home::show);
        route.get("/about", communities::show);
        route.post("/sign-out", sessions::destroy);

        route.get("/people", people::index);
        route.delete("/people/{person}", people::destroy);
        route.post("/people/{person}/admin", admins::store);
        route.delete("/people/{person}/admin", admins::destroy);
        route.post("/invites", invites::store);
        route.delete("/invites/{invite}", invites::destroy);
        route.get("/account", account::show);
        route.delete("/account/{person}", account::destroy);

        route.put("/account/passkeys/{passkey}", passkeys::update);
        route.delete("/account/passkeys/{passkey}", passkeys::destroy);
        route.delete("/account/pairing-links/{link}", pairing_links::destroy);
        route
            .middleware(Throttle::per_minute(30).bucket("passkey-ceremonies"))
            .group(|route| {
                route.post("/account/confirmation/options", confirmation_options::store);
                route.post("/account/confirmation", confirmations::store);
                route.post("/account/passkeys/options", passkey_options::store);
                route.post("/account/passkeys", passkeys::store);
                route.post("/account/pairing-links", pairing_links::store);
            });
    });

    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.middleware(close_finished_setup).group(|route| {
            route.get("/setup", communities::create);
            route.post("/setup", communities::store);
            route.post("/setup/requests", setup_requests::store);
            route.get("/setup/request", setup_requests::show);
            route.post("/setup/passkey-options", setup_passkey_options::store);
        });

        route.get("/invite", joins::create);
        route
            .middleware(Throttle::per_minute(30).bucket("invite"))
            .group(|route| {
                route.get("/invite/status", joins::show);
                route.post("/invite/passkey-options", join_passkey_options::store);
                route.post("/invite", joins::store);
            });

        route.get("/sign-in", sessions::create);
        route.post("/sign-in", sessions::store);
        route
            .post("/sign-in/options", sign_in_options::store)
            .middleware(Throttle::per_minute(30).bucket("sign-in-options"));

        route.get("/recover", recoveries::create);
        route.post("/recover", recoveries::store);
        route.post("/recover/requests", recovery_requests::store);
        route.delete("/recover/requests/{reference}", recovery_requests::destroy);
        route.get("/recover/request", recovery_requests::show);
        route
            .post("/recover/passkey-options", recovery_passkey_options::store)
            .middleware(Throttle::per_minute(30).bucket("recovery-passkey-options"));
    });

    route.get("/pair", pairings::create);
    route
        .middleware(Throttle::per_minute(30).bucket("pair"))
        .group(|route| {
            route.get("/pair/status", pairings::show);
            route.post("/pair/passkey-options", pairing_passkey_options::store);
            route.post("/pair", pairings::store);
        });

    route.fallback(async || laravel::abort(404));
}
