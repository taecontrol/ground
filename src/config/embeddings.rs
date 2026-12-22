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
    #[env("LOCAL_EMBEDDINGS_MIN_SIMILARITY", default = "0.65")]
    pub local_min_similarity: String,
}

impl EmbeddingSettings {
    pub fn minimum_similarity(&self, strongest: f64) -> f64 {
        if self.provider == "local" {
            self.local_min_similarity
                .parse::<f64>()
                .ok()
                .filter(|value| *value > 0.0 && *value <= 1.0)
                .unwrap_or(0.65)
        } else {
            (0.90 * strongest).clamp(0.35, 0.48)
        }
    }
}
