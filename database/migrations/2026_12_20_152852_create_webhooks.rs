use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema().create("webhooks", |table| {
        table.uuid("id").primary();
        table.foreign_id("member_id").references("members");
        table.text("destination");
        table.foreign_id("created_by").references("members");
        table.string("created_through");
        table.timestamp("created_at");
        table.foreign_id("removed_by").nullable().references("members");
        table.string("removed_through").nullable();
        table.timestamp("removed_at").nullable();
    }).await?;
    tx.query("CREATE UNIQUE INDEX current_webhook ON webhooks (member_id) WHERE removed_at IS NULL").statement().await?;
    tx.schema().create("webhook_deliveries", |table|{
        table.id();
        table.uuid("delivery").unique();
        table.foreign_uuid("webhook_id").references("webhooks");
        table.uuid("space_id");
        table.string("kind");
        table.big_integer("number").nullable();
        table.timestamp("expires_at");
        table.timestamp("due_at");
        table.integer("attempts").default(0);
        table.index(["webhook_id","space_id"]);
        table.index(["due_at"]);
        table.index(["expires_at"]);
    }).await
}
