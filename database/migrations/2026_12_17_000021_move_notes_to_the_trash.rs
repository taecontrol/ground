use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("notes", |table| {
            table.timestamp("trashed_at").nullable();
            table.foreign_id("trashed_by").nullable().references("members");

            table.index(["space_id", "trashed_at"]);
            table.check(
                "notes_trash_names_who_moved_it",
                db::raw!("(trashed_at IS NULL) = (trashed_by IS NULL)"),
            );
        })
        .await?;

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
                    ],
                )
                .change();
        })
        .await
}
