use laravel::{
    crypt,
    db::{self, col},
    queue::{Attempt, Queueable, job},
};

use std::time::Duration;

use crate::access::{self, Evidence, Refusal};
use crate::actions::notifications::{WriteNotification, sender_holding};
use crate::services::push::{Destination, Outcome};
use crate::support::locale::Locale;

#[derive(Queueable)]
pub struct SendNotification {
    pub subscription: i64,
    pub revision: i64,
}

#[job(retry_for = 1.hours(), backoff = 1.minutes(), timeout = 30.seconds())]
impl SendNotification {
    async fn handle(self, attempt: &Attempt) -> laravel::Result<()> {
        let subscription = db::table("push_subscriptions").filter(col("id").eq(self.subscription));
        let Some((session, person, started_at, destination, key, locale)) = subscription
            .clone()
            .select([
                "session_id",
                "person_id",
                "started_at",
                "destination",
                "sender_key",
                "locale",
            ])
            .first::<(String, i64, i64, String, String, String)>()
            .await?
        else {
            return Ok(());
        };
        let Some(sender) = sender_holding(&key)? else {
            subscription.delete().await?;
            return Ok(());
        };
        let later = match attempt.number() {
            1 => Duration::from_secs(15),
            2 => Duration::from_mins(1),
            3 => Duration::from_mins(5),
            _ => Duration::from_mins(15),
        };
        let destination: Destination = crypt::decrypt(&destination)?;
        let Some(device) = destination.connect().await else {
            attempt.release(later);
            return Ok(());
        };

        let evidence = Evidence::PersonSession {
            person,
            session,
            started_at: Some(started_at),
            confirmation: None,
        };
        let write = WriteNotification {
            revision: self.revision,
            locale: Locale::from_tag(&locale).unwrap_or(Locale::En),
        };
        let notification = match access::execute(evidence, write).await {
            Ok(Some(notification)) => notification,
            Ok(None) => return Ok(()),
            Err(error) if matches!(error.downcast_ref(), Some(Refusal::SignedOut)) => {
                subscription.delete().await?;
                return Ok(());
            }
            Err(error) => return Err(error),
        };

        match device.send(&sender, &serde_json::to_vec(&notification)?).await? {
            Outcome::Accepted => {}
            Outcome::Gone => {
                subscription.delete().await?;
            }
            Outcome::Later(wait) => attempt.release(wait.unwrap_or(later).max(later)),
            Outcome::Refused(status) => tracing::warn!(status, "A push service refused a notification"),
        }
        Ok(())
    }
}
