use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("spaces", |table| {
            table.uuid("id").primary();
            table.string("name").length(80);
            table.string("purpose").length(160).nullable();
            table.enumeration("visibility", ["open", "members_only"]);
            table.timestamp("deleted_at").nullable();
            table.foreign_id("deleted_by").nullable().references("members");
            table.timestamps();

            table.check(
                "spaces_deletion_names_who_deleted",
                db::raw!("(deleted_at IS NULL) = (deleted_by IS NULL)"),
            );
        })
        .await?;

    tx.schema()
        .create("space_members", |table| {
            table.id();
            table.foreign_uuid("space_id").references("spaces").cascade_on_delete();
            table.foreign_id("member_id").references("members");
            table.timestamps();

            table.unique(["space_id", "member_id"]);
            table.index(["member_id"]);
        })
        .await?;

    tx.schema()
        .create("space_events", |table| {
            table.id();
            table.foreign_uuid("space_id").references("spaces").cascade_on_delete();
            table.enumeration(
                "kind",
                [
                    "created",
                    "renamed",
                    "purpose_changed",
                    "opened",
                    "closed",
                    "joined",
                    "added",
                    "removed",
                    "left",
                    "claimed",
                    "deleted",
                    "restored",
                ],
            );
            table.foreign_id("actor_id").references("members");
            table.enumeration("client", ["web"]);
            table.foreign_id("subject_id").nullable().references("members");
            table.jsonb("detail").nullable();
            table.timestamps();

            table.index(["space_id", "id"]);
        })
        .await?;

    tx.schema()
        .create("space_purges", |table| {
            table.id();
            table.uuid("space_id");
            table.foreign_id("purged_by").references("members");
            table.enumeration("client", ["web"]);
            table.timestamps();
        })
        .await
}
