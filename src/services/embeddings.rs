use std::cell::Cell;
use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

use laravel::ai::{self, EmbeddingsResponse, ProviderTarget};
use laravel::config::ai::OpenAiCompatible;
use laravel::http::client::{Client, PendingRequest, Response, reqwest};
use serde::Deserialize;
use serde::de::IgnoredAny;
use serde_json::json;
use url::{Host, Url};

use crate::config::embeddings::EmbeddingSettings;

const OPENROUTER_URL: &str = "https://openrouter.ai/api/v1/embeddings";
const OPENROUTER_MODEL: &str = "openai/text-embedding-3-small";
const MAX_TEXTS: usize = 100;
const MAX_TEXT_BYTES: usize = 32 * 1024;
const MAX_BATCH_BYTES: usize = 1024 * 1024;

pub struct Embeddings {
    texts: Vec<String>,
}

#[derive(Clone, Copy, Debug, thiserror::Error, PartialEq)]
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
    pub(crate) fn search_provider() -> Option<String> {
        Self::index_key()?;
        Some(laravel::config().section::<EmbeddingSettings>().provider.clone())
    }

    pub(crate) fn index_key() -> Option<Vec<u8>> {
        let config = laravel::config();
        let settings = config.section::<EmbeddingSettings>();
        if !settings.enabled.eq_ignore_ascii_case("true") {
            return None;
        }
        let (endpoint, model) = match settings.provider.as_str() {
            "openrouter" if !settings.openrouter_key.as_deref()?.is_empty() => (OPENROUTER_URL, OPENROUTER_MODEL),
            "local" => (settings.local_url.as_deref()?, settings.local_model.as_deref()?),
            _ => return None,
        };
        Some(crate::support::secrets::digest(&format!(
            "v1\0{}\0{endpoint}\0{model}",
            settings.provider
        )))
    }

    pub fn for_texts(texts: Vec<String>) -> Self {
        Self { texts }
    }

    pub async fn generate(self) -> Result<EmbeddingsResponse, Error> {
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

    async fn request(self, settings: &EmbeddingSettings) -> Result<EmbeddingsResponse, Error> {
        let count = self.texts.len();
        let name = settings.provider.as_str();
        let mut batch = ai::embeddings(self.texts)
            .without_cache()
            .deduplicate(false)
            .provider_option(name, "encoding_format", json!("float"));
        let mut provider = OpenAiCompatible::new("").header("x-ground-embeddings", "1");
        let (endpoint, model, dimensions) = match name {
            "openrouter" => {
                let key = settings
                    .openrouter_key
                    .as_deref()
                    .filter(|key| !key.is_empty() && key.bytes().all(|b| b.is_ascii_graphic()))
                    .ok_or(Error::Configuration)?;
                provider = provider.api_key(key);
                batch = batch.provider_option(name, "provider", json!({"data_collection": "deny"}));
                (Endpoint::new(OPENROUTER_URL)?, OPENROUTER_MODEL, Some(1536))
            }
            "local" => {
                let model = settings
                    .local_model
                    .as_deref()
                    .filter(|name| !name.is_empty() && name.trim() == *name && !name.contains(char::is_control))
                    .ok_or(Error::Configuration)?;
                let url = settings.local_url.as_deref().ok_or(Error::Configuration)?;
                (Endpoint::local(url).await?, model, None)
            }
            _ => return Err(Error::Configuration),
        };
        let provider = ProviderTarget::from(provider.embedding_model(model)).with_name(name);
        let exchange = Exchange {
            endpoint,
            count,
            validation: Cell::new(Err(Error::Unavailable)),
        };
        let mut response = EXCHANGE
            .scope(exchange, async {
                let result = batch.provider(provider).await;
                EXCHANGE.with(|call| call.validation.get())?;
                result.map_err(|_| Error::InvalidResponse)
            })
            .await?;
        let first = response.first().ok_or(Error::InvalidResponse)?;
        let size = dimensions.unwrap_or_else(|| first.dimensions());
        if response.embeddings.iter().any(|vector| {
            vector.dimensions() != size || vector.iter().any(|x| !x.is_finite()) || vector.iter().all(|x| *x == 0.0)
        }) {
            return Err(Error::InvalidResponse);
        }
        response.model = model.to_owned();
        Ok(response)
    }
}

struct Endpoint {
    url: Url,
    addresses: Vec<SocketAddr>,
}

impl Endpoint {
    fn new(endpoint: &str) -> Result<Self, Error> {
        let url = Url::parse(endpoint).map_err(|_| Error::Configuration)?;
        if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
            return Err(Error::Configuration);
        }
        Ok(Self {
            url,
            addresses: Vec::new(),
        })
    }

    async fn local(endpoint: &str) -> Result<Self, Error> {
        let mut endpoint = Self::new(endpoint)?;
        let url = &endpoint.url;
        match url.host().ok_or(Error::Configuration)? {
            Host::Domain(name) => {
                let port = url.port_or_known_default().ok_or(Error::Configuration)?;
                endpoint.addresses = tokio::net::lookup_host((name, port))
                    .await
                    .map_err(|_| Error::Unavailable)?
                    .filter(|address| private(address.ip()))
                    .collect();
                if endpoint.addresses.is_empty() {
                    return Err(Error::Configuration);
                }
            }
            Host::Ipv4(ip) if private(ip.into()) => (),
            Host::Ipv6(ip) if private(ip.into()) => (),
            _ => return Err(Error::Configuration),
        }
        Ok(endpoint)
    }

    fn send_to(&self, request: &PendingRequest) -> PendingRequest {
        let host = self.url.domain().map(str::to_owned);
        let addresses = self.addresses.clone();
        request
            .post(self.url.as_str())
            .redact_url()
            .configure_transport(move |transport| {
                let transport = transport
                    .no_proxy()
                    .redirect(reqwest::redirect::Policy::none())
                    .retry(reqwest::retry::never());
                match &host {
                    Some(name) if !addresses.is_empty() => transport.resolve_to_addrs(name, &addresses),
                    _ => transport,
                }
            })
    }
}

fn private(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(ip) => ip.is_loopback() || ip.is_private(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local(),
    }
}

struct Exchange {
    endpoint: Endpoint,
    count: usize,
    validation: Cell<Result<(), Error>>,
}

tokio::task_local! {
    static EXCHANGE: Exchange;
}

pub(crate) fn http_client() -> Client {
    Client::new()
        .before_sending(|request| {
            if request.header_value("x-ground-embeddings") != Some("1") {
                return request;
            }
            EXCHANGE
                .try_with(|call| call.endpoint.send_to(&request))
                .unwrap_or(request)
        })
        .after_response(|response| {
            let _ = EXCHANGE.try_with(|call| {
                if response.url() == call.endpoint.url.as_str() && response.successful() {
                    call.validation.set(validate_indices(response, call.count));
                }
            });
        })
}

fn validate_indices(response: &Response, count: usize) -> Result<(), Error> {
    #[derive(Deserialize)]
    struct Batch {
        data: Vec<Item>,
    }

    #[derive(Deserialize)]
    struct Item {
        index: usize,
        embedding: Vec<IgnoredAny>,
    }

    let mut batch: Batch = response.json().map_err(|_| Error::InvalidResponse)?;
    batch.data.sort_unstable_by_key(|item| item.index);
    if batch.data.len() != count
        || batch
            .data
            .iter()
            .enumerate()
            .any(|(i, item)| item.index != i || item.embedding.is_empty())
    {
        return Err(Error::InvalidResponse);
    }
    Ok(())
}
