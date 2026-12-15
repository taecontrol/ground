use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("people", |table| {
            table.big_integer("member_id").primary();
            table.string("kind").default("person");
            table.string("email").length(254);
            table.uuid("webauthn_user_handle").unique();
            table.boolean("is_admin").default(false);
            table.timestamp("removed_at").nullable();
            table.timestamps();

            table
                .foreign(["member_id", "kind"])
                .references("members", ["id", "kind"])
                .cascade_on_delete();
            table.check("people_kind_is_person", col("kind").eq("person"));
        })
        .await
}
