use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("spaces", |table| {
            table.jsonb("states").default(
                r#"[
                    {"id":1,"en":"To do","es":"Por hacer","finished":false},
                    {"id":2,"en":"Doing","es":"En curso","finished":false},
                    {"id":3,"en":"Done","es":"Terminada","finished":true}
                ]"#,
            );
        })
        .await?;

    for name in ["notes", "note_versions"] {
        tx.schema()
            .alter(name, |table| {
                table.integer("card_version").default(0);
                table.integer("state").nullable();
                table.foreign_id("assignee").nullable().references("members");
                table.date("due").nullable();
                table.foreign_id("card_by").nullable().references("members");
                table.enumeration("card_client", ["web"]).nullable();
                table.timestamp("card_at").nullable();
                table.check(
                    "card_fields_match",
                    db::raw!("(state IS NULL) = (assignee IS NULL) AND (state IS NOT NULL OR due IS NULL)"),
                );
                table.check(
                    "card_changes_are_stamped",
                    db::raw!(
                        "(card_version = 0 AND state IS NULL AND card_by IS NULL
                      AND card_client IS NULL AND card_at IS NULL)
                     OR (card_version > 0 AND card_by IS NOT NULL
                         AND card_client IS NOT NULL AND card_at IS NOT NULL)"
                    ),
                );
            })
            .await?;
    }

    tx.schema()
        .alter("note_versions", |table| {
            table.drop_unique(["note_id", "text_version"]);
            table.unique(["note_id", "text_version", "card_version"]);
            table.index(["note_id", "card_version"]);
        })
        .await?;

    tx.schema()
        .alter("receipts", |table| {
            table.integer("card_version").nullable();
        })
        .await
}
