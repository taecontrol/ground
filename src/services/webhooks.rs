use super::oauth_clients::public;
use hmac::{Hmac, KeyInit, Mac};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::time::Duration;
use url::{Host, Url};

#[derive(Serialize, Deserialize)]
pub(crate) struct Destination {
    pub url: String,
    pub key: String,
}

pub(crate) fn address(input: &str) -> Option<Url> {
    if input.len() > 2048 || input.contains('\\') || input.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let url = Url::parse(input).ok()?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || !input.get(..8)?.eq_ignore_ascii_case("https://")
    {
        return None;
    }
    match url.host()? {
        Host::Domain(host) => {
            let domain = host.trim_end_matches('.');
            if !domain.contains('.')
                || domain.ends_with(".local")
                || domain.ends_with(".localhost")
                || domain.split('.').any(|label| {
                    label.is_empty()
                        || label.len() > 63
                        || !label.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
                })
            {
                return None;
            }
        }
        Host::Ipv4(ip) if !public(ip.into()) => return None,
        Host::Ipv6(ip) if !public(ip.into()) => return None,
        _ => {}
    }
    Some(url)
}

pub(crate) struct Receiver {
    client: Client,
    url: Url,
    key: String,
}

pub(super) async fn connect(url: &Url) -> Option<Client> {
    let mut builder = Client::builder()
        .https_only(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .timeout(Duration::from_secs(5));
    if let Some(domain) = url.domain() {
        let lookup = tokio::net::lookup_host((domain, url.port_or_known_default()?));
        let socket = tokio::time::timeout(Duration::from_secs(3), lookup)
            .await
            .ok()?
            .ok()?
            .find(|address| public(address.ip()))?;
        builder = builder.resolve(domain, socket);
    }
    builder.build().ok()
}

impl Destination {
    pub async fn resolve(self) -> Option<Receiver> {
        let url = address(&self.url)?;
        Some(Receiver {
            client: connect(&url).await?,
            url,
            key: self.key,
        })
    }
}

impl Receiver {
    pub async fn completed(self, body: Vec<u8>) -> bool {
        let timestamp = laravel::now().timestamp().as_second().to_string();
        let signature = signature(&self.key, &timestamp, &body);
        let Ok(response) = self
            .client
            .post(self.url)
            .header("Content-Type", "application/json")
            .header("Stripe-Signature", signature)
            .body(body)
            .send()
            .await
        else {
            return false;
        };
        !retryable(response.status())
    }
}

fn signature(key: &str, timestamp: &str, body: &[u8]) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).expect("HMAC accepts any key length");
    mac.update(timestamp.as_bytes());
    mac.update(b".");
    mac.update(body);
    let digest = mac
        .finalize()
        .into_bytes()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    format!("t={timestamp},v1={digest}")
}

fn retryable(status: StatusCode) -> bool {
    status.is_server_error()
        || matches!(
            status,
            StatusCode::FOUND
                | StatusCode::TEMPORARY_REDIRECT
                | StatusCode::REQUEST_TIMEOUT
                | StatusCode::TOO_MANY_REQUESTS
                | StatusCode::TOO_EARLY
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn temporary_redirects_retry_the_original_destination() {
        assert!(retryable(StatusCode::TEMPORARY_REDIRECT));
        assert!(retryable(StatusCode::SERVICE_UNAVAILABLE));
        assert!(retryable(StatusCode::TOO_MANY_REQUESTS));
        assert!(!retryable(StatusCode::GONE));
        assert!(!retryable(StatusCode::NO_CONTENT));
    }

    #[test]
    fn the_signature_header_includes_the_timestamp_and_covers_the_exact_body() {
        assert_eq!(
            signature("test-key", "1797777777", br#"{"kind":"replied"}"#),
            "t=1797777777,v1=1487b358a2575efe4fb255605babb36d8c21821fd20f86321225567c91d6d65f"
        );
    }
}
