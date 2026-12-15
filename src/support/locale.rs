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

    pub fn from_tag(tag: &str) -> Option<Locale> {
        let language = tag.split(['-', '_']).next()?.trim().to_ascii_lowercase();

        match language.as_str() {
            "en" => Some(Locale::En),
            "es" => Some(Locale::Es),
            _ => None,
        }
    }

    pub fn as_tag(self) -> &'static str {
        match self {
            Locale::En => "en",
            Locale::Es => "es",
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_browser_language_decides_on_a_first_visit() {
        assert_eq!(Locale::preferred("es-CR,es;q=0.9,en;q=0.8"), Locale::Es);
        assert_eq!(Locale::preferred("fr-FR,en-US;q=0.7,es;q=0.6"), Locale::En);
        assert_eq!(Locale::preferred("de, es;q=0.5"), Locale::Es);
        assert_eq!(Locale::preferred("es;q=0, en;q=0.1"), Locale::En);
        assert_eq!(Locale::preferred(""), Locale::En);
    }
}
