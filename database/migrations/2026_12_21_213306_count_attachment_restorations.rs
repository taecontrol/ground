use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("attachments", |table| {
            table.integer("restorations").default(0);
            table.check("nonnegative_restorations", db::raw!("restorations >= 0"));
        })
        .await
}
