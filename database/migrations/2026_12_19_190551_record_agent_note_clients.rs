use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("credentials", |table| {
            table.unique(["id", "agent_id", "name"]);
        })
        .await?;
    tx.schema()
        .alter("notes", |table| {
            table.drop_check("notes_created_client_check");
            table.foreign_id("created_credential").nullable();
            table
                .foreign(["created_credential", "created_by", "created_client"])
                .references("credentials", ["id", "agent_id", "name"]);
            table.check(
                "creation_client_has_source",
                db::raw!("created_credential IS NOT NULL OR created_client = 'web'"),
            );
        })
        .await?;
    for name in ["notes", "note_versions"] {
        tx.schema()
            .alter(name, |table| {
                table.drop_check(format!("{name}_text_client_check"));
                table.foreign_id("text_credential").nullable();
                table
                    .foreign(["text_credential", "text_by", "text_client"])
                    .references("credentials", ["id", "agent_id", "name"]);
                table.check(
                    "text_client_has_source",
                    db::raw!("text_credential IS NOT NULL OR text_client = 'web'"),
                );
            })
            .await?;
    }
    Ok(())
}
