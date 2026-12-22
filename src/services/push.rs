use aes_gcm::aead::{Aead, KeyInit as _};
use aes_gcm::{Aes128Gcm, Key, Nonce};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use hkdf::Hkdf;
use hmac::{Hmac, Mac};
use laravel::crypt::Encrypter;
use p256::ecdsa::{Signature, SigningKey, signature::Signer};
use p256::elliptic_curve::{Generate, sec1::ToSec1Point};
use p256::{PublicKey, SecretKey};
use reqwest::{Client, StatusCode, header::RETRY_AFTER};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::Sha256;
use std::time::Duration;
use url::Url;

use super::webhooks::{address, connect};

const RECORD_SIZE: u32 = 4096;
const LAST_RECORD: u8 = 2;
const DAY: u32 = 24 * 60 * 60;
const TOKEN_WINDOW: i64 = 11 * 60 * 60;

#[derive(Serialize, Deserialize)]
pub struct Destination {
    endpoint: String,
    device_key: String,
    device_secret: String,
}

impl Destination {
    pub fn new(endpoint: String, device_key: String, device_secret: String) -> Option<Self> {
        address(&endpoint)?;
        let destination = Self {
            endpoint,
            device_key,
            device_secret,
        };
        destination.keys()?;
        Some(destination)
    }

    pub fn endpoint(&self) -> &str {
        &self.endpoint
    }

    fn keys(&self) -> Option<(PublicKey, [u8; 16])> {
        let key = URL_SAFE_NO_PAD.decode(&self.device_key).ok()?;
        let secret = URL_SAFE_NO_PAD.decode(&self.device_secret).ok()?;
        Some((PublicKey::from_sec1_bytes(&key).ok()?, secret.try_into().ok()?))
    }

    pub async fn connect(self) -> Option<Device> {
        let (key, secret) = self.keys()?;
        let url = address(&self.endpoint)?;
        Some(Device {
            client: connect(&url).await?,
            url,
            key,
            secret,
        })
    }
}

pub struct Sender {
    key: SecretKey,
    contact: String,
}

impl Sender {
    pub fn current(encrypter: &Encrypter, contact: &str) -> Self {
        Self::derived(encrypter.key(), contact)
    }

    pub fn holding(encrypter: &Encrypter, contact: &str, public_key: &str) -> Option<Self> {
        encrypter
            .keys()
            .map(|key| Self::derived(key, contact))
            .find(|sender| sender.public_key() == public_key)
    }

    fn derived(app_key: &[u8], contact: &str) -> Self {
        let key = (0..=u8::MAX)
            .find_map(|attempt| {
                let mut mac = Hmac::<Sha256>::new_from_slice(app_key).expect("HMAC accepts any key length");
                mac.update(b"ground web push v1");
                mac.update(&[attempt]);
                SecretKey::from_slice(&mac.finalize().into_bytes()).ok()
            })
            .expect("almost every digest is a P-256 key");
        Self {
            key,
            contact: contact.to_owned(),
        }
    }

    pub fn public_key(&self) -> String {
        URL_SAFE_NO_PAD.encode(uncompressed(&self.key.public_key()))
    }

    fn authorization(&self, service: &Url, now: i64) -> String {
        let claims = json!({
            "aud": service.origin().ascii_serialization(),
            "exp": (now / TOKEN_WINDOW + 2) * TOKEN_WINDOW,
            "sub": self.contact,
        });
        let header = json!({ "typ": "JWT", "alg": "ES256" });
        let signed = [header, claims]
            .map(|part| URL_SAFE_NO_PAD.encode(part.to_string()))
            .join(".");
        let signature: Signature = SigningKey::from(&self.key).sign(signed.as_bytes());
        let signature = URL_SAFE_NO_PAD.encode(signature.to_bytes());
        format!("vapid t={signed}.{signature}, k={}", self.public_key())
    }
}

pub struct Device {
    client: Client,
    url: Url,
    key: PublicKey,
    secret: [u8; 16],
}

#[derive(Debug, PartialEq)]
pub enum Outcome {
    Accepted,
    Gone,
    Later(Option<Duration>),
    Refused(u16),
}

impl Device {
    pub async fn send(self, sender: &Sender, message: &[u8]) -> laravel::Result<Outcome> {
        let once = SecretKey::generate();
        let body = encrypted(message, &self.key, &self.secret, &once, &rand::random())?;
        let response = self
            .client
            .post(self.url.clone())
            .header(
                "Authorization",
                sender.authorization(&self.url, laravel::now().timestamp().as_second()),
            )
            .header("Content-Encoding", "aes128gcm")
            .header("Content-Type", "application/octet-stream")
            .header("TTL", DAY)
            .header("Topic", "inbox")
            .header("Urgency", "high")
            .body(body)
            .send()
            .await;
        let Ok(response) = response else {
            return Ok(Outcome::Later(None));
        };
        let wait = response
            .headers()
            .get(RETRY_AFTER)
            .and_then(|value| value.to_str().ok()?.parse().ok())
            .map(Duration::from_secs);
        Ok(outcome(response.status(), wait))
    }
}

fn outcome(status: StatusCode, wait: Option<Duration>) -> Outcome {
    match status {
        status if status.is_success() => Outcome::Accepted,
        StatusCode::NOT_FOUND | StatusCode::GONE => Outcome::Gone,
        StatusCode::TOO_MANY_REQUESTS | StatusCode::REQUEST_TIMEOUT => Outcome::Later(wait),
        status if status.is_server_error() => Outcome::Later(wait),
        status => Outcome::Refused(status.as_u16()),
    }
}

fn uncompressed(key: &PublicKey) -> Vec<u8> {
    key.to_sec1_point(false).as_bytes().to_vec()
}

fn encrypted(
    message: &[u8],
    device: &PublicKey,
    device_secret: &[u8; 16],
    once: &SecretKey,
    salt: &[u8; 16],
) -> laravel::Result<Vec<u8>> {
    let sender = uncompressed(&once.public_key());
    let shared = once.diffie_hellman(device);
    let context = [b"WebPush: info\0".as_slice(), &uncompressed(device), &sender].concat();
    let secret: [u8; 32] = expanded(device_secret, shared.raw_secret_bytes(), &context)?;
    let key: [u8; 16] = expanded(salt, &secret, b"Content-Encoding: aes128gcm\0")?;
    let nonce: [u8; 12] = expanded(salt, &secret, b"Content-Encoding: nonce\0")?;
    let sealed = Aes128Gcm::new(&Key::<Aes128Gcm>::from(key))
        .encrypt(&Nonce::from(nonce), [message, &[LAST_RECORD]].concat().as_slice())
        .map_err(|_| laravel::abort(500))?;

    Ok([
        salt.as_slice(),
        &RECORD_SIZE.to_be_bytes(),
        &[u8::try_from(sender.len())?],
        &sender,
        &sealed,
    ]
    .concat())
}

fn expanded<const N: usize>(salt: &[u8], input: &[u8], context: &[u8]) -> laravel::Result<[u8; N]> {
    let mut output = [0; N];
    Hkdf::<Sha256>::new(Some(salt), input)
        .expand(context, &mut output)
        .map_err(|_| laravel::abort(500))?;
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use laravel::config::app::App;
    use laravel::crypt::Cipher;
    use p256::ecdsa::{VerifyingKey, signature::Verifier};

    fn bytes(text: &str) -> Vec<u8> {
        URL_SAFE_NO_PAD.decode(text).unwrap()
    }

    #[test]
    fn the_message_matches_the_example_of_rfc_8291() {
        let device = PublicKey::from_sec1_bytes(&bytes(
            "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        ))
        .unwrap();
        let once = SecretKey::from_slice(&bytes("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")).unwrap();
        let body = encrypted(
            b"When I grow up, I want to be a watermelon",
            &device,
            &bytes("BTBZMqHH6r4Tts7J_aSIgg").try_into().unwrap(),
            &once,
            &bytes("DGv6ra1nlYgDCS1FRnbzlw").try_into().unwrap(),
        )
        .unwrap();
        assert_eq!(
            URL_SAFE_NO_PAD.encode(body),
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
        );
    }

    #[test]
    fn the_token_is_signed_for_one_service_and_reused_within_a_day() {
        let encrypter = Encrypter::new([7; 32], Cipher::Aes256Cbc).unwrap();
        let sender = Sender::current(&encrypter, "https://ground.acme.example");
        let service = Url::parse("https://push.example.org/send/private?x=1").unwrap();
        let now = 1_797_811_200;
        let token = sender.authorization(&service, now);
        let (token, key) = token.strip_prefix("vapid t=").unwrap().split_once(", k=").unwrap();
        assert_eq!(key, sender.public_key());

        let (signed, signature) = token.rsplit_once('.').unwrap();
        VerifyingKey::from_sec1_bytes(&bytes(key))
            .unwrap()
            .verify(signed.as_bytes(), &Signature::from_slice(&bytes(signature)).unwrap())
            .unwrap();
        let claims: serde_json::Value = serde_json::from_slice(&bytes(signed.split_once('.').unwrap().1)).unwrap();
        assert_eq!(claims["aud"], "https://push.example.org");
        assert_eq!(claims["sub"], "https://ground.acme.example");
        let lasts = claims["exp"].as_i64().unwrap() - now;
        assert!((3600..i64::from(DAY)).contains(&lasts), "{lasts}");

        let next_minute = sender.authorization(&service, now + 60);
        assert!(next_minute.contains(token));
    }

    #[test]
    fn a_device_keeps_its_sender_after_the_application_key_rotates() {
        let before = Encrypter::new("7".repeat(32), Cipher::Aes256Cbc).unwrap();
        let known = Sender::current(&before, "").public_key();
        let after = Encrypter::new("8".repeat(32), Cipher::Aes256Cbc).unwrap();
        assert!(Sender::holding(&before, "", &known).is_some());
        assert_ne!(Sender::current(&after, "").public_key(), known);
        assert!(Sender::holding(&after, "", &known).is_none());
        let both = Encrypter::from_config(&App {
            key: Some("8".repeat(32)),
            previous_keys: vec!["7".repeat(32)],
            ..App::default()
        })
        .unwrap();
        assert!(Sender::holding(&both, "", &known).is_some());
    }

    #[test]
    fn only_a_service_that_forgot_the_device_ends_the_subscription() {
        assert_eq!(outcome(StatusCode::CREATED, None), Outcome::Accepted);
        assert_eq!(outcome(StatusCode::GONE, None), Outcome::Gone);
        assert_eq!(outcome(StatusCode::NOT_FOUND, None), Outcome::Gone);
        assert_eq!(outcome(StatusCode::FORBIDDEN, None), Outcome::Refused(403));
        let wait = Some(Duration::from_mins(2));
        assert_eq!(outcome(StatusCode::TOO_MANY_REQUESTS, wait), Outcome::Later(wait));
        assert_eq!(outcome(StatusCode::BAD_GATEWAY, None), Outcome::Later(None));
    }
}
