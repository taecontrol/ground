use laravel::db::{self, col};
use laravel::prelude::*;
use laravel::{
    crypt::{self, Encrypter},
    queue, task,
};
use serde::Serialize;

use super::inbox;
use crate::access::{Operation, Permit, Refusal, Rule};
use crate::jobs::SendNotification;
use crate::models::{AttentionRevision, Member, Note, SecurityEvent, SecurityEventKind};
use crate::services::push::{Destination, Sender};
use crate::support::{locale::Locale, secrets};

#[derive(Serialize)]
pub struct Standing {
    key: String,
    on: bool,
}

pub struct OwnNotifications;

pub struct TurnOn {
    pub destination: Destination,
    pub sender_key: String,
    pub started_at: i64,
    pub locale: Locale,
}

pub struct TurnOff;

pub struct WriteIn {
    pub locale: Locale,
}

pub struct WriteNotification {
    pub revision: i64,
    pub locale: Locale,
}

#[derive(Serialize)]
pub struct Notification {
    title: String,
    body: String,
    lang: Locale,
    path: String,
    waiting: usize,
}

fn subscriptions() -> db::Builder {
    db::table("push_subscriptions")
}

fn of_session<O>(permit: &Permit<O>) -> db::Builder {
    subscriptions().filter(col("session_id").eq(permit.session()))
}

pub fn current_sender() -> laravel::Result<Sender> {
    let config = laravel::config();
    Ok(Sender::current(&Encrypter::from_config(&config.app)?, &config.app.url))
}

pub fn sender_holding(public_key: &str) -> laravel::Result<Option<Sender>> {
    let config = laravel::config();
    Ok(Sender::holding(
        &Encrypter::from_config(&config.app)?,
        &config.app.url,
        public_key,
    ))
}

impl Operation for OwnNotifications {
    type Output = Standing;
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Standing> {
        let held: Option<String> = of_session(&permit).value("sender_key").await?;
        let on = match held {
            Some(key) => sender_holding(&key)?.is_some(),
            None => false,
        };
        let key = current_sender()?.public_key();
        Ok(Standing { key, on })
    }
}

impl Operation for TurnOn {
    type Output = ();
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        let person = permit.actor().member_id;
        let digest = secrets::digest(self.destination.endpoint());
        of_session(&permit).delete().await?;
        subscriptions()
            .filter(col("endpoint_digest").eq(&digest))
            .delete()
            .await?;
        subscriptions()
            .insert(db::values! {
                session_id:permit.session(), person_id:person, started_at:self.started_at,
                endpoint_digest:digest, destination:crypt::encrypt(self.destination)?,
                sender_key:self.sender_key, locale:self.locale.tag(), created_at:permit.stamp().at()
            })
            .await?;
        SecurityEvent::by_person(
            person,
            SecurityEventKind::NotificationsOn,
            person,
            permit.stamp().client(),
        )
        .await?;
        Ok(())
    }
}

impl Operation for TurnOff {
    type Output = ();
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        let person = permit.actor().member_id;
        if of_session(&permit).delete().await? > 0 {
            SecurityEvent::by_person(
                person,
                SecurityEventKind::NotificationsOff,
                person,
                permit.stamp().client(),
            )
            .await?;
        }
        Ok(())
    }
}

impl Operation for WriteIn {
    type Output = ();
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        of_session(&permit)
            .update(db::values! { locale: self.locale.tag() })
            .await?;
        Ok(())
    }
}

pub(super) async fn announce(revision: &AttentionRevision) -> laravel::Result<()> {
    let asks = matches!(revision.action.as_str(), "requested" | "assigned");
    if !asks || revision.author_id == revision.recipient_id {
        return Ok(());
    }
    let devices: Vec<i64> = subscriptions()
        .filter(col("person_id").eq(revision.recipient_id))
        .pluck("id")
        .await?;
    if devices.is_empty() {
        return Ok(());
    }
    let revision = revision.id;
    db::after_commit(async move || {
        let notifications = devices
            .into_iter()
            .map(|subscription| SendNotification { subscription, revision });
        if !matches!(task::timeout(2.seconds(), queue::bulk(notifications)).await, Ok(Ok(_))) {
            tracing::warn!("A notification was not queued, and the request still waits in the Inbox");
        }
        Ok(())
    })
    .await
}

impl Operation for WriteNotification {
    type Output = Option<Notification>;
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Option<Notification>> {
        let idle_limit = *laravel::config().session.lifetime;
        let live = db::table("sessions")
            .filter(col("id").eq(permit.session()))
            .filter(col("last_activity").ge(laravel::now().timestamp() - idle_limit))
            .exists()
            .await?;
        if !live {
            return Err(Refusal::SignedOut.into());
        }
        let asked: Vec<Option<i64>> = inbox::waiting(&permit)
            .select([db::raw!(
                "(select max(source.id) from attention_revisions as source
                    where source.note_id = ar.note_id and source.recipient_id = ar.recipient_id
                    and source.action in ('requested','assigned') and source.author_id <> source.recipient_id
                    and not exists (select 1 from attention_revisions as closed
                        where closed.note_id = ar.note_id and closed.recipient_id = ar.recipient_id
                        and closed.revision > source.revision and not
                            case source.action when 'assigned' then closed.assigned else closed.explicit end))"
            )
            .alias("asked")])
            .get::<(Option<i64>,)>()
            .await?
            .into_iter()
            .map(|(asked,)| asked)
            .collect();
        if asked.iter().max() != Some(&Some(self.revision)) {
            return Ok(None);
        }
        let revision = AttentionRevision::query()
            .filter(AttentionRevision::id.eq(self.revision))
            .first_or_fail()
            .await?;
        let note = Note::query()
            .filter(Note::id.eq(revision.note_id))
            .first_or_fail()
            .await?;
        let sender = Member::query()
            .filter(Member::id.eq(revision.author_id))
            .first_or_fail()
            .await?;
        let waiting = asked.len();
        let (title, body) = match self.locale {
            Locale::En => (
                format!("{} needs you", sender.name),
                match waiting {
                    1 => "1 note waits in your Inbox".to_owned(),
                    _ => format!("{waiting} notes wait in your Inbox"),
                },
            ),
            Locale::Es => (
                format!("{} te necesita", sender.name),
                match waiting {
                    1 => "1 nota espera en tu Bandeja".to_owned(),
                    _ => format!("{waiting} notas esperan en tu Bandeja"),
                },
            ),
        };
        Ok(Some(Notification {
            title,
            body,
            lang: self.locale,
            path: format!("/notes/{}", note.number),
            waiting,
        }))
    }
}
