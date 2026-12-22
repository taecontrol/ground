mod support;

use laravel::testing::prelude::*;

#[laravel::test]
async fn the_installed_app_carries_the_community_name(app: Application) -> laravel::Result<()> {
    app.get("/app.webmanifest")
        .await
        .assert_ok()
        .assert_header("content-type", "application/manifest+json")
        .assert_json_path("name", "Ground");

    support::community().await?;

    app.get("/app.webmanifest")
        .await
        .assert_ok()
        .assert_json_path("name", "Acme")
        .assert_json_path("short_name", "Acme")
        .assert_json_path("start_url", "/")
        .assert_json_path("display", "standalone");

    Ok(())
}

#[laravel::test]
async fn the_shortcuts_of_the_app_icon_speak_the_language_of_the_person(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let session = support::sign_in(&app, &ana).await;

    for (language, names) in [
        ("en-US,en;q=0.9", ["Work", "Spaces", "Members"]),
        ("es-CO,es;q=0.9", ["Trabajo", "Espacios", "Miembros"]),
    ] {
        let manifest = app
            .get("/app.webmanifest")
            .header("accept-language", language)
            .await
            .assert_ok()
            .json();
        let shortcuts = manifest["shortcuts"].as_array().unwrap();
        assert_eq!(
            names,
            shortcuts
                .iter()
                .map(|shortcut| shortcut["name"].as_str().unwrap())
                .collect::<Vec<_>>()[..]
        );

        for shortcut in shortcuts {
            app.get(shortcut["url"].as_str().unwrap())
                .with_cookies_from(&session)
                .await
                .assert_ok();
        }
    }

    Ok(())
}

#[laravel::test]
async fn what_other_apps_share_opens_a_screen_for_members_only(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let session = support::sign_in(&app, &ana).await;
    let manifest = app.get("/app.webmanifest").await.assert_ok().json();
    let target = &manifest["share_target"];
    assert_eq!("POST", target["method"]);
    assert_eq!("multipart/form-data", target["enctype"]);
    assert_eq!(
        json!({
            "title": "title",
            "text": "text",
            "url": "url",
            "files": [{ "name": "files", "accept": ["*/*"] }],
        }),
        target["params"]
    );
    let screen = target["action"].as_str().unwrap();

    let refused = app.get(screen).await;
    refused.assert_redirect_to("/sign-in");
    app.get("/sign-in")
        .with_cookies_from(&refused)
        .await
        .assert_inertia()
        .equals("resume", screen);
    app.get(screen)
        .with_cookies_from(&session)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Share");

    Ok(())
}

#[laravel::test]
async fn the_screen_a_device_keeps_names_nobody_even_with_a_session(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let session = support::sign_in(&app, &ana).await;
    app.get("/about")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("person.name", "Ana Morales");

    app.get("/offline")
        .with_cookies_from(&session)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Offline")
        .equals("person", json!(null))
        .equals("spaces", json!(null));

    Ok(())
}
