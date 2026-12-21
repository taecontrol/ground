use laravel::prelude::*;
use serde_json::json;

use crate::models::Community;

const ICON_FIELD: &str = "#1231b8";

pub async fn show() -> laravel::Result<impl IntoResponse> {
    let name = Community::current()
        .await?
        .map_or_else(|| "Ground".to_owned(), |community| community.name);

    Ok(Json(json!({
        "id": "/",
        "name": name,
        "short_name": name,
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "background_color": ICON_FIELD,
        "theme_color": ICON_FIELD,
        "icons": [
            { "src": "/icons/app-192.png", "sizes": "192x192", "type": "image/png" },
            { "src": "/icons/app-512.png", "sizes": "512x512", "type": "image/png" },
            { "src": "/icons/app-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" },
        ],
    }))
    .with_header("content-type", "application/manifest+json")
    .with_header("cache-control", "no-cache"))
}
