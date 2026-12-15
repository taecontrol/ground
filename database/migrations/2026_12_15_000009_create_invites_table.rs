use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("invites", |table| {
            table.id();
            table.binary("token_digest").unique();
            table.foreign_id("created_by").references("people").column("member_id");
            table.enumeration("created_through", ["web"]);
            table.timestamp("expires_at");
            table.timestamp("used_at").nullable();
            table
                .foreign_id("used_by")
                .nullable()
                .references("people")
                .column("member_id");
            table.timestamp("revoked_at").nullable();
            table
                .foreign_id("revoked_by")
                .nullable()
                .references("people")
                .column("member_id");
            table.enumeration("revoked_through", ["web"]).nullable();
            table.timestamps();

            table.index(["created_by"]);
            table.check(
                "invites_use_names_the_person",
                db::raw!("(used_at IS NULL) = (used_by IS NULL)"),
            );
            table.check(
                "invites_revocation_is_stamped",
                db::raw!(
                    "(revoked_at IS NULL) = (revoked_by IS NULL) AND (revoked_at IS NULL) = (revoked_through IS NULL)"
                ),
            );
            table.check(
                "invites_end_one_way",
                db::raw!("used_at IS NULL OR revoked_at IS NULL"),
            );
        })
        .await
}
