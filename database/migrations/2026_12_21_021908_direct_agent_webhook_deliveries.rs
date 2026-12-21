use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("webhook_deliveries", |table| {
            table.foreign_id("attention_id").nullable().references("attention_revisions").cascade_on_delete();
        })
        .await?;
    tx.query(
        "CREATE FUNCTION skip_legacy_agent_deliveries() RETURNS trigger AS $$
         BEGIN
             IF EXISTS (SELECT 1 FROM webhooks w JOIN agents a ON a.member_id = w.member_id
                        WHERE w.id = NEW.webhook_id) THEN
                 RETURN NULL;
             END IF;
             RETURN NEW;
         END;
         $$ LANGUAGE plpgsql",
    )
    .statement()
    .await?;
    tx.query(
        "CREATE TRIGGER skip_legacy_agent_deliveries BEFORE INSERT ON webhook_deliveries
         FOR EACH ROW WHEN (NEW.attention_id IS NULL) EXECUTE FUNCTION skip_legacy_agent_deliveries()",
    )
    .statement()
    .await?;
    tx.query(
        "DELETE FROM webhook_deliveries d USING webhooks w, agents a
         WHERE d.webhook_id = w.id AND w.member_id = a.member_id",
    )
    .statement()
    .await?;
    Ok(())
}
