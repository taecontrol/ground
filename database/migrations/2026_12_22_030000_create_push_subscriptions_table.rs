use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("push_subscriptions", |table| {
            table.id();
            table.string("session_id").unique();
            table
                .foreign("session_id")
                .references("sessions", "id")
                .cascade_on_delete();
            table
                .foreign_id("person_id")
                .references("people")
                .column("member_id")
                .cascade_on_delete();
            table.big_integer("started_at");
            table.binary("endpoint_digest").unique();
            table.text("destination");
            table.string("sender_key");
            table.string("locale");
            table.timestamp("created_at");
            table.index(["person_id"]);
        })
        .await?;

    tx.schema()
        .alter("security_events", |table| {
            table
                .enumeration(
                    "kind",
                    [
                        "account_created",
                        "signed_in",
                        "signed_out",
                        "identity_confirmed",
                        "admin_granted",
                        "admin_revoked",
                        "passkey_added",
                        "passkey_renamed",
                        "passkey_removed",
                        "pairing_link_created",
                        "pairing_link_cancelled",
                        "account_recovered",
                        "notifications_on",
                        "notifications_off",
                    ],
                )
                .change();
        })
        .await
}
