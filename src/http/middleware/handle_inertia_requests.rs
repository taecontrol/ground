use laravel::inertia::{self, Props, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::access::{self, Evidence};
use crate::actions::inbox::CountWaiting;
use crate::actions::spaces::OwnSpaces;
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
        let viewer: Option<Person> = request.user().await?;
        let signed_in = viewer.is_some();
        let person = viewer.as_ref().map(|person| SignedInPerson {
            id: person.member_id,
            name: person.name().to_owned(),
            email: person.email.clone(),
        });
        let session = request.session()?.clone();
        let waiter = viewer.as_ref().map(|person| Evidence::of(person, &session));

        Ok(props! {
            locale => Locale::of(request),
            if signed_in {
                community => inertia::once(async || -> laravel::Result<_> {
                    Ok(Community::current().await?.map(|community| community.name))
                }),
            } else {
                community => inertia::lazy(async || -> laravel::Result<_> {
                    Ok(Community::current().await?.map(|community| community.name))
                }),
            }
            person => person,
            app_url => laravel::config().app.url.clone(),
            waiting => inertia::lazy(async move || match waiter {
                Some(evidence) => access::execute(evidence, CountWaiting).await.map(Some),
                None => Ok(None),
            }).always(),
            spaces => inertia::lazy(async move || match viewer {
                Some(person) => access::execute(Evidence::of(&person, &session), OwnSpaces).await.map(Some),
                None => Ok(None),
            }),
        })
    }

    fn configure(&self, config: inertia::Config) -> inertia::Config {
        config.encrypt_history(true)
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}
