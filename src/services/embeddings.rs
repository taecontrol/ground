use std::net::IpAddr;
use std::sync::LazyLock;
use std::time::Duration;

use laravel::db::Vector;
use laravel::http::client::{Client, PendingRequest, reqwest};
use laravel::stream::TryStreamExt;
use serde::Deserialize;
use serde_json::json;
use url::{Host, Url};

use crate::config::embeddings::EmbeddingSettings;

const OPENROUTER_URL: &str = "https://openrouter.ai/api/v1/embeddings";
const OPENROUTER_MODEL: &str = "openai/text-embedding-3-small";
const MAX_TEXTS: usize = 100;
const MAX_TEXT_BYTES: usize = 32 * 1024;
const MAX_BATCH_BYTES: usize = 1024 * 1024;
const MAX_RESPONSE_BYTES: usize = 8 * 1024 * 1024;

static HTTP: LazyLock<Client> = LazyLock::new(|| {
    Client::new().configure_transport(|transport| {
        transport
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
    })
});

pub struct Embeddings {
    texts: Vec<String>,
}

#[derive(Debug)]
pub struct Response {
    pub model: String,
    pub embeddings: Vec<Vector>,
}

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum Error {
    #[error("Semantic search is disabled")]
    Disabled,
    #[error("Check the embedding provider settings")]
    Configuration,
    #[error("Provide a batch of nonempty texts within the embedding limits")]
    InvalidInput,
    #[error("The embedding provider is unavailable")]
    Unavailable,
    #[error("The embedding provider returned invalid vectors")]
    InvalidResponse,
}

impl Embeddings {
    pub fn for_texts(texts: Vec<String>) -> Self {
        Self { texts }
    }

    pub async fn generate(self) -> Result<Response, Error> {
        let config = laravel::config();
        let settings = config.section::<EmbeddingSettings>();
        if !settings.enabled.eq_ignore_ascii_case("true") {
            return Err(Error::Disabled);
        }
        if self.texts.is_empty()
            || self.texts.len() > MAX_TEXTS
            || self
                .texts
                .iter()
                .any(|text| text.trim().is_empty() || text.len() > MAX_TEXT_BYTES)
            || self.texts.iter().map(String::len).sum::<usize>() > MAX_BATCH_BYTES
        {
            return Err(Error::InvalidInput);
        }
        tokio::time::timeout(Duration::from_secs(5), self.request(settings))
            .await
            .map_err(|_| Error::Unavailable)?
    }

    async fn request(self, settings: &EmbeddingSettings) -> Result<Response, Error> {
        let count = self.texts.len();
        let mut payload = json!({"encoding_format": "float"});
        payload["input"] = self.texts.into();
        let (request, model, dimensions) = match settings.provider.as_str() {
            "openrouter" => {
                let key = settings
                    .openrouter_key
                    .as_deref()
                    .filter(|key| !key.is_empty() && key.bytes().all(|b| b.is_ascii_graphic()))
                    .ok_or(Error::Configuration)?;
                payload["provider"] = json!({"data_collection": "deny"});
                (HTTP.post(OPENROUTER_URL).token(key), OPENROUTER_MODEL, Some(1536))
            }
            "local" => {
                let model = settings
                    .local_model
                    .as_deref()
                    .filter(|name| !name.is_empty() && name.trim() == *name && !name.contains(char::is_control))
                    .ok_or(Error::Configuration)?;
                let url = settings.local_url.as_deref().ok_or(Error::Configuration)?;
                (local(url).await?, model, None)
            }
            _ => return Err(Error::Configuration),
        };
        payload["model"] = model.into();
        let response = request.json(payload).stream().await.map_err(|_| Error::Unavailable)?;
        if !response.status().is_success() {
            return Err(Error::Unavailable);
        }
        let mut bytes = Vec::new();
        let mut chunks = response.chunks();
        while let Some(chunk) = chunks.try_next().await.map_err(|_| Error::Unavailable)? {
            if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
                return Err(Error::InvalidResponse);
            }
            bytes.extend_from_slice(&chunk);
        }
        let batch: Batch = serde_json::from_slice(&bytes).map_err(|_| Error::InvalidResponse)?;
        batch.ordered(count, model, dimensions)
    }
}

async fn local(endpoint: &str) -> Result<PendingRequest, Error> {
    let url = Url::parse(endpoint).map_err(|_| Error::Configuration)?;
    if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
        return Err(Error::Configuration);
    }
    let request = HTTP.post(url.as_str()).redact_url();
    match url.host().ok_or(Error::Configuration)? {
        Host::Domain(name) => {
            let port = url.port_or_known_default().ok_or(Error::Configuration)?;
            let addresses: Vec<_> = tokio::net::lookup_host((name, port))
                .await
                .map_err(|_| Error::Unavailable)?
                .filter(|address| private(address.ip()))
                .collect();
            if addresses.is_empty() {
                return Err(Error::Configuration);
            }
            let name = name.to_owned();
            Ok(request.configure_transport(move |transport| transport.resolve_to_addrs(&name, &addresses)))
        }
        Host::Ipv4(ip) if private(ip.into()) => Ok(request),
        Host::Ipv6(ip) if private(ip.into()) => Ok(request),
        _ => Err(Error::Configuration),
    }
}

fn private(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(ip) => ip.is_loopback() || ip.is_private(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local(),
    }
}

#[derive(Deserialize)]
struct Batch {
    data: Vec<Item>,
}

#[derive(Deserialize)]
struct Item {
    index: usize,
    embedding: Vector,
}

impl Batch {
    fn ordered(mut self, count: usize, model: &str, expected: Option<usize>) -> Result<Response, Error> {
        self.data.sort_unstable_by_key(|item| item.index);
        let dimensions = self.data.first().ok_or(Error::InvalidResponse)?.embedding.len();
        if expected.is_some_and(|size| dimensions != size)
            || self.data.len() != count
            || self.data.iter().enumerate().any(|(index, item)| {
                item.index != index
                    || item.embedding.len() != dimensions
                    || item.embedding.iter().any(|x| !x.is_finite())
                    || item.embedding.iter().all(|x| *x == 0.0)
            })
        {
            return Err(Error::InvalidResponse);
        }
        Ok(Response {
            model: model.to_owned(),
            embeddings: self.data.into_iter().map(|item| item.embedding).collect(),
        })
    }
}
