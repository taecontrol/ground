use laravel::config::ai::Ai;
use laravel::config::{self, Env, Section};

#[config::section]
fn ai(_env: &Env) -> Ai {
    Ai::default()
}

#[derive(Clone, Section)]
pub struct EmbeddingSettings {
    #[env("SEMANTIC_SEARCH_ENABLED", default = "false")]
    pub enabled: String,
    #[env("AI_EMBEDDINGS_PROVIDER", default = "openrouter")]
    pub provider: String,
    #[env("OPENROUTER_API_KEY")]
    pub openrouter_key: Option<String>,
    #[env("LOCAL_EMBEDDINGS_URL")]
    pub local_url: Option<String>,
    #[env("LOCAL_EMBEDDINGS_MODEL")]
    pub local_model: Option<String>,
}
