use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    for table_name in ["notes", "note_versions"] {
        tx.schema()
            .alter(table_name, |table| {
                table.drop_check(format!("{table_name}_card_client_check"));
                table.foreign_id("card_credential").nullable();
                table
                    .foreign(["card_credential", "card_by", "card_client"])
                    .references("credentials", ["id", "agent_id", "name"]);
                table.check(
                    "card_client_has_source",
                    db::raw!(
                        "(card_credential IS NULL AND (card_client IS NULL OR card_client = 'web'))
                         OR (card_credential IS NOT NULL AND card_client IS NOT NULL AND card_by IS NOT NULL)"
                    ),
                );
            })
            .await?;
    }
    Ok(())
}
