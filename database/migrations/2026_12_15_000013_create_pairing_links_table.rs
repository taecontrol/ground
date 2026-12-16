use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("pairing_links", |table| {
            table.id();
            table.binary("token_digest").unique();
            table
                .foreign_id("person_id")
                .unique()
                .references("people")
                .column("member_id")
                .cascade_on_delete();
            table.string("name").length(60);
            table.timestamp("expires_at");
            table.timestamps();
        })
        .await
}
