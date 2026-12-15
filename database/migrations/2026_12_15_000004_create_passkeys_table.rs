use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("passkeys", |table| {
            table.id();
            table
                .foreign_id("person_id")
                .references("people")
                .column("member_id")
                .cascade_on_delete();
            table.binary("credential_id").unique();
            table.jsonb("credential");
            table.timestamp("last_used_at").nullable();
            table.timestamps();
        })
        .await
}
