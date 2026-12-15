use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("people", |table| {
            table
                .foreign_id("removed_by")
                .nullable()
                .references("people")
                .column("member_id");
            table.enumeration("removed_through", ["web"]).nullable();

            table.check(
                "people_removal_is_stamped",
                db::raw!(
                    "(removed_at IS NULL) = (removed_by IS NULL) AND (removed_at IS NULL) = (removed_through IS NULL)"
                ),
            );
        })
        .await?;

    tx.query("CREATE UNIQUE INDEX people_active_email_unique ON people (lower(email)) WHERE removed_at IS NULL")
        .statement()
        .await?;

    Ok(())
}
