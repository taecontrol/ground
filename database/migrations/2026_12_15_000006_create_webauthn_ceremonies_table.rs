use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("webauthn_ceremonies", |table| {
            table.uuid("id").primary();
            table.enumeration("purpose", ["setup", "sign_in"]);
            table.jsonb("state");
            table.jsonb("account").nullable();
            table.timestamp("expires_at").index();
            table.timestamps();
        })
        .await
}
