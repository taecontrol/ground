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
    app.get("/setup")
        .header("accept-language", "es")
        .cookie(locale::COOKIE, "en")
        .await
        .assert_inertia()
        .equals("locale", "en");
}

#[laravel::test]
async fn an_unknown_chosen_language_falls_back_to_the_browser_one(app: Application) {
    app.get("/setup")
        .header("accept-language", "es")
        .cookie(locale::COOKIE, "fr")
        .await
        .assert_inertia()
        .equals("locale", "es");
}
