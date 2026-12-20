use crate::jobs::DeliverWebhook;
use laravel::{
    db::{self, col},
    queue,
    str::Uuid,
    stream::TryStreamExt,
};

pub async fn recover() -> laravel::Result<()> {
    let now = laravel::now().timestamp();
    db::table("webhook_deliveries")
        .filter(col("expires_at").le(now))
        .delete()
        .await?;
    let mut pages = db::table("webhook_deliveries")
        .select(["id", "delivery"])
        .filter(col("due_at").le(now))
        .chunk_by_id::<(i64, Uuid)>(100, "id");
    while let Some(rows) = pages.try_next().await? {
        queue::bulk(rows.into_iter().map(|(_, delivery)| DeliverWebhook { delivery })).await?;
    }
    Ok(())
}
