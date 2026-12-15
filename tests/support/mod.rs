#![allow(dead_code)]

use app::actions::invites;
use app::models::{Community, Invite, Member, MemberKind, Person};
use app::services::JoinAccount;
use hmac::{Hmac, KeyInit, Mac};
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use sha2::Sha256;
use webauthn_rs::prelude::Passkey as Credential;

pub async fn community() -> laravel::Result<Person> {
    create!(Community { name: "Acme" }).await?;

    person("Ana Morales", "ana@acme.example", true).await
}

pub async fn person(name: &str, email: &str, is_admin: bool) -> laravel::Result<Person> {
    create!(Person {
        member: Member {
            kind: MemberKind::Person,
            name,
        },
        email,
        webauthn_user_handle: Uuid::new_v4(),
        is_admin,
    })
    .await
}

pub async fn sign_in(app: &Application, person: &Person) -> TestResponse {
    sign_in_started(app, person, 0).await
}

pub async fn sign_in_started(app: &Application, person: &Person, seconds_ago: i64) -> TestResponse {
    let key = app.encrypter().expect("the test application has a key").key();
    let fingerprint: String = Hmac::<Sha256>::new_from_slice(key)
        .expect("HMAC accepts keys of any length")
        .finalize()
        .into_bytes()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();

    app.get("/sign-in")
        .with_session(json!({
            "_auth": { "web": { "id": person.member_id, "fingerprint": fingerprint } },
        }))
        .with_session(started(seconds_ago))
        .await
}

pub fn started(seconds_ago: i64) -> serde_json::Value {
    json!({ "auth": { "started_at": laravel::now().timestamp().as_second() - seconds_ago } })
}

pub async fn link(app: &Application, admin: &TestResponse) -> String {
    let created = app.post("/invites").with_cookies_from(admin).await;
    created.assert_ok();
    let url = created.json()["url"]
        .as_str()
        .expect("the link is in the response")
        .to_owned();

    url.split_once("/invite#")
        .expect("the secret is in the fragment")
        .1
        .to_owned()
}

pub async fn pending(token: &str) -> laravel::Result<Option<Invite>> {
    invites::pending(Some(token)).await
}

pub async fn account(token: &str, name: &str, email: &str) -> laravel::Result<JoinAccount> {
    let invite = pending(token).await?.expect("the link is pending");

    Ok(account_for(invite.id, name, email))
}

pub fn account_for(invite_id: i64, name: &str, email: &str) -> JoinAccount {
    JoinAccount {
        invite_id,
        name: name.into(),
        email: email.into(),
        user_handle: Uuid::new_v4(),
    }
}

pub fn credential() -> Credential {
    serde_json::from_str(include_str!("../fixtures/passkey.json")).expect("the fixture is a passkey")
}
