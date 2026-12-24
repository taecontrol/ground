#![allow(dead_code)]

use app::access::Evidence;
use app::actions::{confirmations, invites};
use app::models::{Community, Invite, Member, MemberKind, Passkey, Person, SecurityEvent, SecurityEventKind};
use app::services::{JoinAccount, UsedPasskey};
use hmac::{Hmac, KeyInit, Mac};
use laravel::db::{self, col};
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

pub fn base64_url(bytes: &[u8]) -> String {
    use base64::Engine;

    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

const PASSKEY: &str = include_str!("../fixtures/passkey.json");

pub fn credential() -> Credential {
    serde_json::from_str(PASSKEY).expect("the fixture is a passkey")
}

pub async fn passkey(person: &Person, name: Option<&str>, credential_id: impl AsRef<[u8]>) -> laravel::Result<Passkey> {
    let credential_id = credential_id.as_ref();
    let mut credential: serde_json::Value = serde_json::from_str(PASSKEY)?;
    credential["cred"]["cred_id"] = json!(base64_url(credential_id));

    create!(Passkey {
        person_id: person.member_id,
        credential_id: credential_id.to_vec(),
        credential: db::Json(serde_json::from_value::<Credential>(credential)?),
        name,
    })
    .await
}

pub fn used(passkey: &Passkey) -> UsedPasskey {
    let result = json!({
        "cred_id": base64_url(&passkey.credential_id),
        "needs_update": false,
        "user_verified": true,
        "backup_state": false,
        "backup_eligible": false,
        "counter": 0,
        "extensions": {},
    });

    UsedPasskey {
        id: passkey.id,
        result: serde_json::from_value(result).expect("the result of a passkey use"),
    }
}

pub async fn confirmed(person: &Person, passkey: &Passkey) -> laravel::Result<serde_json::Value> {
    let confirmation = confirmations::give(person.member_id, passkey.id, laravel::now().timestamp()).await?;

    Ok(json!({ "webauthn": { "confirmed": confirmation } }))
}

pub async fn evidence(person: &Person, confirmation: Option<&serde_json::Value>) -> laravel::Result<Evidence> {
    let session: String = db::table("sessions")
        .filter(col("user_id").eq(person.member_id))
        .order_by(col("last_activity").desc())
        .value("id")
        .await?
        .expect("the person has a session");
    let confirmation = confirmation
        .map(|held| serde_json::from_value(held["webauthn"]["confirmed"].clone()).expect("the id of a confirmation"));

    Ok(Evidence::PersonSession {
        person: person.member_id,
        session,
        started_at: Some(laravel::now().timestamp().as_second()),
        confirmation,
    })
}

pub async fn events(person: &Person, kind: SecurityEventKind) -> laravel::Result<Vec<SecurityEvent>> {
    SecurityEvent::query()
        .filter(SecurityEvent::person_id.eq(person.member_id) & SecurityEvent::kind.eq(kind))
        .order_by(SecurityEvent::id.asc())
        .get()
        .await
}

pub async fn pairing_link(app: &Application, session: &TestResponse, confirmed: &serde_json::Value) -> String {
    let created = app
        .post("/account/pairing-links")
        .json(json!({ "name": "Phone" }))
        .with_cookies_from(session)
        .with_session(confirmed.clone())
        .await;
    created.assert_ok();
    let url = created.json()["url"]
        .as_str()
        .expect("the link is in the response")
        .to_owned();

    url.split_once("/pair#")
        .expect("the secret is in the fragment")
        .1
        .to_owned()
}

pub const NEIGHBOURING_IPV6_NETWORK: [u16; 8] = [0x2001, 0xdb8, 0, 2, 0, 0, 0, 1];

pub fn address_on_one_ipv6_network(host: u16) -> [u16; 8] {
    [0x2001, 0xdb8, 0, 1, 0, 0, 0, host]
}
