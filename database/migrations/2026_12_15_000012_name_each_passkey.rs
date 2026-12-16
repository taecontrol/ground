use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("passkeys", |table| {
            table.string("name").length(60).nullable();
        })
        .await
}
