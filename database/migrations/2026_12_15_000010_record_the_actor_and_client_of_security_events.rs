use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("security_events", |table| {
            table
                .enumeration(
                    "kind",
                    [
                        "account_created",
                        "signed_in",
                        "signed_out",
                        "admin_granted",
                        "admin_revoked",
                    ],
                )
                .change();
            table
                .foreign_id("actor_id")
                .nullable()
                .references("people")
                .column("member_id")
                .cascade_on_delete();
            table.enumeration("client", ["web"]).nullable();
        })
        .await?;

    tx.query("UPDATE security_events SET client = 'web'").statement().await?;
    tx.query("UPDATE security_events SET actor_id = person_id WHERE actor = 'person'")
        .statement()
        .await?;

    tx.schema()
        .alter("security_events", |table| {
            table.enumeration("client", ["web"]).change();
            table.check(
                "security_events_only_the_console_has_no_actor",
                db::raw!("(actor = 'console') = (actor_id IS NULL)"),
            );
        })
        .await
}
