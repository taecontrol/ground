use laravel::testing::prelude::*;

#[laravel::test]
async fn the_first_visit_follows_the_browser_language(app: Application) {
    for (languages, expected) in [
        ("fr-CA, es;q=0.8, en;q=0.5", "es"),
        ("de", "en"),
        ("es-CR,es;q=0.9,en;q=0.8", "es"),
        ("fr-FR,en-US;q=0.7,es;q=0.6", "en"),
        ("de, es;q=0.5", "es"),
        ("es;q=0, en;q=0.1", "en"),
        ("", "en"),
        ("es-CR", "es"),
        ("en;q=0.4, es;q=0.9", "es"),
        ("es;q=0", "en"),
    ] {
        app.get("/setup")
            .header("accept-language", languages)
            .await
            .assert_see_html(&format!("<html lang=\"{expected}\">"))
            .assert_inertia()
            .equals("locale", expected);
    }
}

#[laravel::test]
async fn a_chosen_language_overrides_the_browser_only_when_supported(app: Application) {
    for (chosen, expected) in [("en", "en"), ("fr", "es")] {
        app.get("/setup")
            .header("accept-language", "es")
            .header("cookie", format!("ground_locale={chosen}"))
            .await
            .assert_inertia()
            .equals("locale", expected);
    }
}
