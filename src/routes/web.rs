use crate::http::handlers::oauth;
use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::{LimitUploads, Throttle, Timeout};
use laravel::prelude::*;

use crate::http::handlers::{
    account, admins, agents, attachments, cards, citable_notes, communities, confirmation_options, confirmations,
    deleted_spaces, home, inbox, invites, join_passkey_options, joins, note_openings, note_search, note_versions,
    notes, notification_language, notifications, offline, own_spaces, pairing_links, pairing_passkey_options, pairings,
    passkey_options, passkeys, people, recoveries, recovery_passkey_options, recovery_requests, replies, sessions,
    setup_passkey_options, setup_requests, shares, sign_in_options, space_columns, space_guide, space_history,
    space_initial_view, space_membership, space_people, space_states, space_trash, space_visibility, spaces,
    unattended_spaces, webhooks, work,
};
use crate::http::middleware::close_finished_setup;

pub fn routes(route: &mut Router) {
    route.middleware(Authenticate).group(|route| {
        route.get("/", home::show);
        route.get("/work", work::index);
        route.get("/work/cards", work::cards);
        route.get("/share", shares::show);
        route.get("/inbox", inbox::index);
        route.post("/inbox/{number}", inbox::store);
        route.post("/inbox/{number}/reply", replies::store);
        route.put("/inbox/{number}", inbox::update);
        route.delete("/inbox/{number}", inbox::destroy);
        route
            .get("/oauth/authorize", oauth::authorize)
            .middleware(Throttle::per_minute(30).bucket("oauth-consent"));
        route.post("/oauth/authorize", oauth::decide);
        route.delete("/credentials/{credential}", oauth::revoke);
        route.get("/about", communities::show);
        route.post("/sign-out", sessions::destroy);

        route.post("/members/{member}/webhook", webhooks::store);
        route.delete("/members/{member}/webhook/{hook}", webhooks::destroy);
        route.post("/agents", agents::store);
        route.put("/agents/{agent}", agents::update);
        route.delete("/agents/{agent}", agents::destroy);
        route.put("/agents/{agent}/pause", agents::pause);
        route.delete("/agents/{agent}/pause", agents::resume);
        route.put("/agents/{agent}/block", agents::block);
        route.delete("/agents/{agent}/block", agents::unblock);
        route.put("/spaces/{space}/agents/{agent}", agents::grant);
        route.delete("/spaces/{space}/agents/{agent}", agents::revoke);
        route.get("/people", people::index);
        route.delete("/people/{person}", people::destroy);
        route.post("/people/{person}/admin", admins::store);
        route.delete("/people/{person}/admin", admins::destroy);
        route.post("/invites", invites::store);
        route.delete("/invites/{invite}", invites::destroy);

        route.get("/spaces", spaces::index);
        route.post("/spaces", spaces::store);
        route.get("/spaces/mine", own_spaces::index);
        route.get("/spaces/new", spaces::create);
        route.get("/spaces/deleted", deleted_spaces::index);
        route.get("/spaces/deleted/{space}", deleted_spaces::show);
        route.put("/spaces/deleted/{space}", deleted_spaces::update);
        route.delete("/spaces/deleted/{space}", deleted_spaces::destroy);
        route.get("/spaces/unattended", unattended_spaces::index);
        route.put("/spaces/unattended/{space}", unattended_spaces::update);
        route.get("/spaces/{space}", spaces::show);
        route.put("/spaces/{space}", spaces::update);
        route.delete("/spaces/{space}", spaces::destroy);
        route.get("/spaces/{space}/settings", spaces::edit);
        route.get("/spaces/{space}/settings/open", space_visibility::open);
        route.get("/spaces/{space}/settings/members-only", space_visibility::close);
        route.get("/spaces/{space}/settings/delete", deleted_spaces::create);
        route.get("/spaces/{space}/leave", space_membership::edit);
        route.put("/spaces/{space}/visibility", space_visibility::update);
        route.get("/spaces/{space}/history", space_history::index);
        route.get("/spaces/{space}/trash", space_trash::index);
        route.put("/spaces/{space}/trash/{number}", space_trash::update);
        route.delete("/spaces/{space}/trash/{number}", space_trash::destroy);
        route.put("/spaces/{space}/states", space_states::update);
        route.put("/spaces/{space}/columns", space_columns::update);
        route.put("/spaces/{space}/initial-view", space_initial_view::update);
        route.put("/spaces/{space}/guide", space_guide::update);
        route.delete("/spaces/{space}/guide/{note}", space_guide::destroy);
        route.post("/spaces/{space}/membership", space_membership::store);
        route.delete("/spaces/{space}/membership", space_membership::destroy);
        route.get("/spaces/{space}/people", space_people::index);
        route.post("/spaces/{space}/people", space_people::store);
        route.get("/spaces/{space}/people/new", space_people::create);
        route.delete("/spaces/{space}/people/{person}", space_people::destroy);
        route.post("/spaces/{space}/notes", notes::store);
        route.get("/citable-notes", citable_notes::index);
        route.post("/note-search", note_search::index);
        route.get("/note-search/{number}", note_search::show);
        route.get("/notes/{number}", notes::show);
        route.get("/notes/{number}/versions", note_versions::index);
        route.get("/notes/{number}/versions/{version}", note_versions::show);
        route.put("/notes/{number}", notes::update);
        route.put("/notes/{number}/card", cards::update);
        route.delete("/notes/{number}", notes::destroy);
        route.delete("/notes/{number}/openings/{opening}", note_openings::destroy);
        route
            .post("/notes/{number}/attachments", attachments::store)
            .middleware(LimitUploads::megabytes(26))
            .middleware(Timeout::after(10.minutes()));
        route.get("/notes/{number}/attachments/{attachment}", attachments::show);
        route.put("/notes/{number}/attachments/{attachment}", attachments::update);
        route.delete("/notes/{number}/attachments/{attachment}", attachments::destroy);

        route.get("/account", account::show);
        route.delete("/account/{person}", account::destroy);
        route.put("/account/notifications", notifications::update);
        route.delete("/account/notifications", notifications::destroy);
        route.put("/account/notifications/language", notification_language::update);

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
            route.put("/setup/requests/{reference}", setup_requests::update);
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

    route.get("/offline", offline::show);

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
