use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("attachments", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("note_id").references("notes").cascade_on_delete();
            table.string("name").length(255);
            table.big_integer("size");
            table.string("content_type").nullable();
            table.foreign_id("added_by").references("members");
            table.enumeration("added_client", ["web"]);
            table.timestamp("removed_at").nullable();
            table.foreign_id("removed_by").nullable().references("members");
            table.enumeration("removed_client", ["web"]).nullable();
            table.timestamps();

            table.index(["note_id", "created_at"]);
            table.check(
                "attachments_removal_names_who_and_how",
                db::raw!(
                    "(removed_at IS NULL) = (removed_by IS NULL) AND (removed_at IS NULL) = (removed_client IS NULL)"
                ),
            );
        })
        .await
}
