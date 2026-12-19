use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("change_counter", |table| {
            table.small_integer("id").primary();
            table.big_integer("last");
            table.check("single_change_counter", db::raw!("id = 1 AND last >= 0"));
        })
        .await?;
    tx.query("INSERT INTO change_counter (id, last) VALUES (1, 0)")
        .statement().await?;

    tx.schema()
        .create("note_changes", |table| {
            table.big_integer("position").primary();
            table.foreign_uuid("space_id").references("spaces").cascade_on_delete();
            table.foreign_uuid("note_id").nullable().references("notes").cascade_on_delete();
            table.foreign_id("event_id").nullable().references("space_events").cascade_on_delete();
            table.string("kind").nullable();
            table.foreign_id("author").nullable().references("members");
            table.string("client").nullable();
            table.timestamp("at").nullable();
            table.big_integer("group_key").nullable();
            table.jsonb("detail").nullable();
            table.index(["space_id", "position"]);
            table.index(["note_id"]);
            table.unique(["event_id"]);
            table.check("change_has_one_source", db::raw!(
                "(event_id IS NOT NULL AND note_id IS NULL AND kind IS NULL AND detail IS NULL)
                 OR (event_id IS NULL AND note_id IS NOT NULL AND kind IS NOT NULL AND author IS NOT NULL
                     AND client IS NOT NULL AND at IS NOT NULL AND detail IS NOT NULL)"
            ));
        })
        .await
}
