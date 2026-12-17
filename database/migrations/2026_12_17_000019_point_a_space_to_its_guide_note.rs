use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("spaces", |table| {
            table
                .foreign_id("guide_note")
                .nullable()
                .references("notes")
                .column("number")
                .null_on_delete();
        })
        .await?;

    tx.schema()
        .alter("space_events", |table| {
            table
                .enumeration(
                    "kind",
                    [
                        "created",
                        "renamed",
                        "purpose_changed",
                        "opened",
                        "closed",
                        "joined",
                        "added",
                        "removed",
                        "left",
                        "claimed",
                        "deleted",
                        "restored",
                        "guide_set",
                        "guide_cleared",
                    ],
                )
                .change();
        })
        .await
}
