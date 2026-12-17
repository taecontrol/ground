use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("note_citations", |table| {
            table.foreign_uuid("note_id").references("notes").cascade_on_delete();
            table.big_integer("number");

            table.primary(["note_id", "number"]);
            table.index(["number"]);
            table.check("note_citations_number_is_positive", db::raw!("number > 0"));
        })
        .await
}
