use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("attachments", |table| {
            table.drop_check("attachments_added_client_check");
            table.foreign_id("added_credential").nullable();
            table
                .foreign(["added_credential", "added_by", "added_client"])
                .references("credentials", ["id", "agent_id", "name"]);
            table.check(
                "attachment_client_has_source",
                db::raw!("added_credential IS NOT NULL OR added_client = 'web'"),
            );
        })
        .await?;
    tx.schema()
        .alter("receipts", |table| {
            table
                .foreign_uuid("attachment_id")
                .nullable()
                .references("attachments")
                .null_on_delete()
                .initially_deferred();
        })
        .await?;
    Ok(())
}
