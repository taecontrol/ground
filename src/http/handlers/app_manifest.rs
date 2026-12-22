use laravel::prelude::*;
use serde_json::{Value, json};

use crate::models::Community;
use crate::support::locale::Locale;

const ICON_FIELD: &str = "#1231b8";

pub async fn show(request: Request) -> laravel::Result<impl IntoResponse> {
    let name = Community::current()
        .await?
        .map_or_else(|| "Ground".to_owned(), |community| community.name);

    let (work, spaces, members) = match Locale::of(&request) {
        Locale::En => ("Work", "Spaces", "Members"),
        Locale::Es => ("Trabajo", "Espacios", "Miembros"),
    };

    Ok(Json(json!({
        "id": "/",
        "name": name,
        "short_name": name,
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "display_override": ["window-controls-overlay", "standalone"],
        "launch_handler": { "client_mode": ["focus-existing", "auto"] },
        "share_target": {
            "action": "/share",
            "method": "POST",
            "enctype": "multipart/form-data",
            "params": {
                "title": "title",
                "text": "text",
                "url": "url",
                "files": [{ "name": "files", "accept": ["*/*"] }],
            },
        },
        "background_color": ICON_FIELD,
        "icons": [
            { "src": "/icons/app-192.png", "sizes": "192x192", "type": "image/png" },
            { "src": "/icons/app-512.png", "sizes": "512x512", "type": "image/png" },
            { "src": "/icons/app-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" },
        ],
        "shortcuts": [
            shortcut(work, "/work", "/icons/shortcut-work.png"),
            shortcut(spaces, "/spaces/mine", "/icons/shortcut-spaces.png"),
            shortcut(members, "/people", "/icons/shortcut-members.png"),
        ],
    }))
    .with_header("content-type", "application/manifest+json")
    .with_header("cache-control", "no-cache")
    .with_header("vary", "accept-language, cookie"))
}

fn shortcut(name: &str, url: &str, icon: &str) -> Value {
    json!({ "name": name, "url": url, "icons": [{ "src": icon, "sizes": "192x192", "type": "image/png" }] })
}
