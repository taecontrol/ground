use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("communities", |table| {
            table.small_integer("id").primary().default(1);
            table.string("name").length(80);
            table.timestamps();

            table.check("communities_one_row", col("id").eq(1));
        })
        .await
}
