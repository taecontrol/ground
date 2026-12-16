use laravel::db::{self, Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("enrolment_grants", |table| {
            table.drop_check("enrolment_grants_setup_has_a_reference");
            table.enumeration("kind", ["setup", "recovery"]).change();
            table
                .foreign_id("person_id")
                .nullable()
                .references("people")
                .column("member_id")
                .cascade_on_delete();
            table.uuid("webauthn_user_handle").nullable().change();
            table.index(["kind", "person_id"]);
            table.check("enrolment_grants_have_a_reference", col("reference").is_not_null());
            table.check(
                "enrolment_grants_setup_shape",
                db::raw!("kind <> 'setup' OR (person_id IS NULL AND webauthn_user_handle IS NOT NULL)"),
            );
            table.check(
                "enrolment_grants_recovery_shape",
                db::raw!(
                    "kind <> 'recovery' OR (webauthn_user_handle IS NULL AND (approved_at IS NULL) = (person_id IS NULL))"
                ),
            );
        })
        .await?;

    tx.schema()
        .alter("webauthn_ceremonies", |table| {
            table
                .enumeration(
                    "purpose",
                    [
                        "setup",
                        "sign_in",
                        "invite",
                        "confirm",
                        "confirmed",
                        "add",
                        "pair",
                        "recovery",
                    ],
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
                        "account_recovered",
                    ],
                )
                .change();
        })
        .await?;

    tx.schema()
        .alter("people", |table| {
            table.drop_check("people_ending_sessions_keeps_one");
            table.check(
                "people_kept_session_needs_a_cut",
                db::raw!("kept_session IS NULL OR sessions_ended_at IS NOT NULL"),
            );
        })
        .await
}
