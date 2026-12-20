use crate::models::OAuthClient;
use reqwest::Client;
use serde::Deserialize;
use std::net::IpAddr;
use std::time::Duration;
use url::{Host, Url};

#[derive(Deserialize)]
pub struct Metadata {
    pub client_name: Option<String>,
    pub client_id: Option<String>,
    pub redirect_uris: Vec<String>,
    pub token_endpoint_auth_method: Option<String>,
}

impl Metadata {
    pub fn valid(&self) -> bool {
        self.token_endpoint_auth_method.as_deref().is_none_or(|v| v == "none")
            && self.client_name.as_deref().is_none_or(|s| {
                !s.trim().is_empty()
                    && s.len() <= 120
                    && !s
                        .chars()
                        .any(|c| c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
            })
            && (1..=16).contains(&self.redirect_uris.len())
            && self.redirect_uris.iter().all(|uri| callback(uri).is_some())
    }
}

pub fn local(url: &Url) -> bool {
    match url.host() {
        Some(Host::Domain("localhost")) => true,
        Some(Host::Ipv4(ip)) => ip.is_loopback(),
        Some(Host::Ipv6(ip)) => ip.is_loopback(),
        _ => false,
    }
}

pub fn callback(input: &str) -> Option<Url> {
    if input.len() > 2048 || input.contains('\\') || input.chars().any(char::is_whitespace) {
        return None;
    }
    let url = Url::parse(input).ok()?;
    if !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.host().is_none()
        || !(url.scheme() == "https" || url.scheme() == "http" && local(&url))
        || url
            .query_pairs()
            .any(|(key, _)| matches!(key.as_ref(), "code" | "state" | "iss" | "error"))
    {
        return None;
    }
    Some(url)
}

pub fn response(mut redirect: Url, state: Option<&str>, result: Result<&str, &str>) -> String {
    let mut pairs = redirect.query_pairs_mut();
    match result {
        Ok(code) => pairs.append_pair("code", code),
        Err(error) => pairs.append_pair("error", error),
    };
    if let Some(state) = state {
        pairs.append_pair("state", state);
    }
    pairs.append_pair("iss", laravel::config().app.url.trim_end_matches('/'));
    pairs.finish().to_string()
}

fn matches_callback(registered: &str, requested: &Url, raw: &str) -> bool {
    if registered == raw {
        return true;
    }
    if !local(requested) {
        return false;
    }
    let Some(mut uri) = callback(registered) else {
        return false;
    };
    uri.set_port(requested.port()).is_ok() && uri == *requested
}

pub async fn identify(id: &str, redirect: &str) -> laravel::Result<Option<String>> {
    let Some(target) = callback(redirect) else {
        return Ok(None);
    };
    let (name, redirects) = if id.starts_with("https://") {
        let Some(metadata) = tokio::time::timeout(Duration::from_secs(4), document(id))
            .await
            .ok()
            .flatten()
        else {
            return Ok(None);
        };
        if metadata.client_id.as_deref() != Some(id) || !metadata.valid() {
            return Ok(None);
        }
        let Some(name) = metadata.client_name else {
            return Ok(None);
        };
        (name, metadata.redirect_uris)
    } else {
        let Some(client) = OAuthClient::query()
            .filter(OAuthClient::identifier.eq(id))
            .first()
            .await?
        else {
            return Ok(None);
        };
        (client.name, client.redirects.0)
    };
    Ok(redirects
        .iter()
        .any(|uri| matches_callback(uri, &target, redirect))
        .then_some(name))
}

async fn document(id: &str) -> Option<Metadata> {
    let url = callback(id)?;
    if url.scheme() != "https" || url.path() == "/" || url.port().is_some() || local(&url) {
        return None;
    }
    let host = url.domain()?;
    let address = tokio::net::lookup_host((host, 443))
        .await
        .ok()?
        .find(|a| public(a.ip()))?;
    let client = Client::builder()
        .https_only(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .resolve(host, address)
        .build()
        .ok()?;
    let mut response = client.get(url).header("Accept", "application/json").send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if bytes.len() + chunk.len() > 16384 {
            return None;
        }
        bytes.extend_from_slice(&chunk)
    }
    serde_json::from_slice(&bytes).ok()
}

pub(super) fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            !v.is_private()
                && !v.is_loopback()
                && !v.is_link_local()
                && !v.is_documentation()
                && !matches!(
                    v.octets(),
                    [0 | 224..=255, ..] | [100, 64..=127, ..] | [192, 0, 0, _] | [192, 88, 99, _] | [198, 18 | 19, ..]
                )
        }
        IpAddr::V6(v) => {
            matches!(v.segments()[0], 0x2000..=0x3fff)
                && !matches!(
                    v.segments(),
                    [0x2001, 0..=0x1ff | 0xdb8, ..] | [0x2002, ..] | [0x3fff, 0..=0xfff, ..]
                )
        }
    }
}
