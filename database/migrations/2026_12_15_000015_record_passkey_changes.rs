use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("webauthn_ceremonies", |table| {
            table
                .enumeration(
                    "purpose",
                    ["setup", "sign_in", "invite", "confirm", "confirmed", "add", "pair"],
                )
                .change();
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
                    ],
                )
                .change();
            table.jsonb("detail").nullable();
        })
        .await
}
