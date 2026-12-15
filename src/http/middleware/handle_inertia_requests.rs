use laravel::inertia::{self, Props, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::models::{Community, Person};
use crate::support::locale::Locale;

pub struct HandleInertiaRequests;

#[derive(Serialize)]
struct SignedInPerson {
    id: i64,
    name: String,
    email: String,
}

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        let person: Option<Person> = request.user().await?;
        let person = person.map(|person| SignedInPerson {
            id: person.member_id,
            name: person.name().to_owned(),
            email: person.email.clone(),
        });
        let community = Community::current().await?.map(|community| community.name);

        Ok(props! {
            locale => Locale::of(request),
            community => community,
            person => person,
            app_url => laravel::config().app.url.clone(),
        })
    }

    fn configure(&self, config: inertia::Config) -> inertia::Config {
        config.encrypt_history(true)
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}
