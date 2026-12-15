use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("webauthn_ceremonies", |table| {
            table.enumeration("purpose", ["setup", "sign_in", "invite"]).change();
        })
        .await
}
