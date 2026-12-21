use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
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
                        "state_edited",
                        "agent_access",
                        "state_deleted",
                    ],
                )
                .change();
        })
        .await
}
