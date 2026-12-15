use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("enrolment_grants", |table| {
            table.id();
            table.enumeration("kind", ["setup"]);
            table.binary("secret_digest").unique();
            table.string("reference").length(7).nullable().unique();
            table.uuid("webauthn_user_handle");
            table.timestamp("approved_at").nullable();
            table.timestamp("expires_at");
            table.timestamp("used_at").nullable();
            table.timestamps();

            table.check(
                "enrolment_grants_setup_has_a_reference",
                col("kind").ne("setup") | col("reference").is_not_null(),
            );
        })
        .await
}
