use app::support::locale;
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_first_visit_follows_the_browser_language(app: Application) {
    app.get("/setup")
        .header("accept-language", "fr-CA, es;q=0.8, en;q=0.5")
        .await
        .assert_see("<html lang=\"es\">")
        .assert_inertia()
        .equals("locale", "es");
    app.get("/setup")
        .header("accept-language", "de")
        .await
        .assert_inertia()
        .equals("locale", "en");
}

#[laravel::test]
async fn a_chosen_language_is_remembered_over_the_browser_one(app: Application) {
    let chosen = app.put("/locale").json(json!({ "locale": "en" })).await;
    chosen.assert_no_content().assert_cookie(locale::COOKIE, "en");

    app.get("/setup")
        .header("accept-language", "es")
        .with_cookies_from(&chosen)
        .await
        .assert_inertia()
        .equals("locale", "en");
}

#[laravel::test]
async fn only_known_languages_can_be_chosen(app: Application) {
    app.put("/locale")
        .json(json!({ "locale": "fr" }))
        .await
        .assert_status(422)
        .assert_cookie_missing(locale::COOKIE);
}
