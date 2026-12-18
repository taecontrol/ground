use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    for name in ["notes", "note_versions"] {
        tx.schema()
            .alter(name, |table| {
                table.text("external_reference").nullable();
                table.check(
                    "reference_belongs_to_card",
                    db::raw!(
                        "external_reference IS NULL OR (state IS NOT NULL
                     AND octet_length(external_reference) BETWEEN 1 AND 2048
                     AND btrim(external_reference) <> '')"
                    ),
                );
            })
            .await?;
    }
    tx.schema()
        .alter("notes", |table| {
            table
                .unique(["space_id", "external_reference"])
                .name("notes_space_external_reference_unique");
        })
        .await
}
