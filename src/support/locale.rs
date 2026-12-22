use laravel::prelude::*;
use serde::{Deserialize, Serialize};

pub const COOKIE: &str = "ground_locale";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Locale {
    En,
    Es,
}

impl Locale {
    pub fn of(request: &Request) -> Locale {
        request
            .cookie(COOKIE)
            .and_then(|chosen| Locale::from_tag(&chosen))
            .unwrap_or_else(|| Locale::preferred(request.header("accept-language").unwrap_or_default()))
    }

    pub fn tag(self) -> &'static str {
        match self {
            Locale::En => "en",
            Locale::Es => "es",
        }
    }

    pub fn from_tag(tag: &str) -> Option<Locale> {
        let language = tag.split(['-', '_']).next()?.trim().to_ascii_lowercase();

        match language.as_str() {
            "en" => Some(Locale::En),
            "es" => Some(Locale::Es),
            _ => None,
        }
    }

    fn preferred(accept_language: &str) -> Locale {
        let mut ranges: Vec<(f32, Locale)> = accept_language
            .split(',')
            .filter_map(|range| {
                let mut parts = range.split(';');
                let locale = Locale::from_tag(parts.next()?)?;
                let quality = parts
                    .find_map(|parameter| parameter.trim().strip_prefix("q="))
                    .map_or(Some(1.0), |quality| quality.trim().parse().ok())?;

                (quality > 0.0).then_some((quality, locale))
            })
            .collect();
        ranges.sort_by(|left, right| right.0.total_cmp(&left.0));

        ranges.first().map_or(Locale::En, |(_, locale)| *locale)
    }
}
