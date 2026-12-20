use crate::access::webhooks::eligible;
use crate::services::webhooks::Destination;
use laravel::prelude::*;
use laravel::{
    crypt,
    db::{self, col},
    str::Uuid,
    stream::{self, StreamExt},
};
use serde::Serialize;

#[derive(Serialize)]
struct Notice {
    delivery: Uuid,
    space: Uuid,
    kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    number: Option<i64>,
}

pub async fn deliver() -> laravel::Result<()> {
    let now = laravel::now().timestamp();
    db::table("webhook_deliveries")
        .filter(col("expires_at").le(now))
        .delete()
        .await?;
    let rows = db::query!(
        "SELECT d.id,d.attempts,w.destination,w.member_id,d.delivery,d.space_id,d.kind,d.number
        FROM webhook_deliveries d JOIN webhooks w ON w.id=d.webhook_id
        WHERE d.due_at<={now} AND w.removed_at IS NULL
        ORDER BY row_number() OVER (PARTITION BY d.webhook_id ORDER BY d.due_at,d.id),d.due_at,d.id LIMIT 32"
    )
    .select()
    .await?;
    let attempts = stream::iter(rows)
        .map(|row| async move {
            let notice = Notice {
                delivery: row.try_get("delivery")?,
                space: row.try_get("space_id")?,
                kind: row.try_get("kind")?,
                number: row.try_get("number")?,
            };
            attempt(
                row.try_get("id")?,
                row.try_get("attempts")?,
                row.try_get("destination")?,
                row.try_get("member_id")?,
                notice,
            )
            .await
        })
        .buffer_unordered(32)
        .collect::<Vec<_>>()
        .await;
    attempts.into_iter().collect()
}

fn delivery(id: i64) -> db::Builder {
    db::table("webhook_deliveries").filter(col("id").eq(id))
}

async fn attempt(id: i64, attempts: i32, encrypted: String, member: i64, notice: Notice) -> laravel::Result<()> {
    let now = laravel::now().timestamp();
    let delay = match attempts {
        0 => 15.seconds(),
        1 => 1.minutes(),
        2 => 5.minutes(),
        3 => 15.minutes(),
        _ => 1.hours(),
    };
    if delivery(id)
        .filter(col("attempts").eq(attempts) & col("expires_at").gt(now))
        .update(db::values! {attempts:attempts+1,due_at:now+delay})
        .await?
        == 0
    {
        return Ok(());
    }
    let destination: Destination = crypt::decrypt(&encrypted)?;
    let Some(receiver) = destination.resolve().await else {
        return Ok(());
    };
    let body = serde_json::to_vec(&notice)?;
    let readable = eligible(notice.space, &[member]).await?.contains(&member);
    if !readable
        || !delivery(id)
            .filter(col("expires_at").gt(laravel::now().timestamp()))
            .exists()
            .await?
        || receiver.completed(body).await
    {
        delivery(id).delete().await?;
    }
    Ok(())
}
