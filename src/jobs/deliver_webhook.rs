use crate::access::webhooks::eligible;
use crate::services::webhooks::Destination;
use laravel::prelude::*;
use laravel::{
    crypt,
    db::{self, col},
    queue::{Attempt, Queueable, job},
    str::Uuid,
};
use serde::Serialize;

#[derive(Queueable)]
pub struct DeliverWebhook {
    pub delivery: Uuid,
}

#[derive(Serialize)]
struct Notice {
    delivery: Uuid,
    space: Uuid,
    kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    number: Option<i64>,
}

#[job(retry_for = 24.hours(), backoff = 1.minutes(), timeout = 30.seconds())]
impl DeliverWebhook {
    async fn handle(self, attempt: &Attempt) -> laravel::Result<()> {
        let delivery = self.delivery;
        let now = laravel::now().timestamp();
        let Some(row) = db::query!(
            "SELECT d.attempts,w.destination,w.member_id,d.space_id,d.kind,d.number
             FROM webhook_deliveries d JOIN webhooks w ON w.id=d.webhook_id
             WHERE d.delivery={delivery} AND d.due_at<={now} AND d.expires_at>{now} AND w.removed_at IS NULL"
        )
        .select_one()
        .await?
        else {
            return Ok(());
        };

        let attempts: i32 = row.try_get("attempts")?;
        let delay = match attempts {
            0 => 15.seconds(),
            1 => 1.minutes(),
            2 => 5.minutes(),
            3 => 15.minutes(),
            _ => 1.hours(),
        };
        let pending = db::table("webhook_deliveries").filter(col("delivery").eq(delivery));
        if pending
            .clone()
            .filter(col("attempts").eq(attempts))
            .update(db::values! {attempts:attempts+1,due_at:now+delay})
            .await?
            == 0
        {
            return Ok(());
        }

        let destination: Destination = crypt::decrypt(&row.try_get::<String>("destination")?)?;
        let Some(receiver) = destination.resolve().await else {
            attempt.release(delay);
            return Ok(());
        };
        let notice = Notice {
            delivery,
            space: row.try_get("space_id")?,
            kind: row.try_get("kind")?,
            number: row.try_get("number")?,
        };
        let member: i64 = row.try_get("member_id")?;
        let body = serde_json::to_vec(&notice)?;
        if !eligible(notice.space, &[member]).await?.contains(&member)
            || !pending
                .clone()
                .filter(col("expires_at").gt(laravel::now().timestamp()))
                .exists()
                .await?
            || receiver.completed(body).await
        {
            pending.delete().await?;
        } else {
            attempt.release(delay);
        }
        Ok(())
    }
}
