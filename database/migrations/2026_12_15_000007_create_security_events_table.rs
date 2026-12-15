use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("security_events", |table| {
            table.id();
            table
                .foreign_id("person_id")
                .references("people")
                .column("member_id")
                .cascade_on_delete();
            table.enumeration("kind", ["account_created", "signed_in", "signed_out"]);
            table.enumeration("actor", ["person", "console"]);
            table.timestamps();

            table.index(["person_id", "created_at"]);
        })
        .await
}
