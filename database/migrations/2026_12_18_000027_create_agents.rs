use laravel::db::{Transaction,col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema().create("agents", |table|{
        table.big_integer("member_id").primary();
        table.string("kind").default("agent");
        table.foreign(["member_id","kind"]).references("members",["id","kind"]);
        table.check("agents_kind_is_agent",col("kind").eq("agent"));
        table.foreign_id("owner_id").references("people").column("member_id");
        table.boolean("paused").default(false);
        table.boolean("blocked").default(false);
        table.timestamp("removed_at").nullable();
        table.timestamps();
        table.index(["owner_id"]);
    }).await?;
    tx.schema().create("agent_events", |table|{
        table.id();
        table.foreign_id("agent_id").references("agents").column("member_id");
        table.foreign_id("actor_id").references("people").column("member_id");
        table.enumeration("client",["web"]);
        table.string("name").length(120);
        table.boolean("paused");
        table.boolean("blocked");
        table.boolean("removed");
        table.timestamps();
        table.index(["agent_id","id"]);
    }).await?;
    tx.schema().create("agent_grants", |table|{
        table.id();
        table.foreign_uuid("space_id").references("spaces").cascade_on_delete();
        table.foreign_id("agent_id").references("agents").column("member_id");
        table.enumeration("access",["read","write"]);
        table.timestamps();
        table.unique(["space_id","agent_id"]);
        table.index(["agent_id"]);
    }).await?;
    tx.schema()
        .alter("space_events", |table| {
            table
                .enumeration(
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
                        "guide_set",
                        "guide_cleared",
                        "note_trashed",
                        "note_restored",
                        "note_purged",
                        "columns_reordered",
                        "state_added",
                        "state_edited","agent_access",
                    ],
                )
                .change();
        })
        .await
}
