use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        "INSERT INTO note_changes (position, space_id, note_id, kind, author, client, at, detail)
         SELECT -row_number() OVER (ORDER BY a.removed_at DESC, a.id DESC),
                n.space_id, a.note_id, 'file_removed', a.removed_by, a.removed_client,
                a.removed_at, jsonb_build_object('file', a.id)
         FROM attachments a JOIN notes n ON n.id = a.note_id
         WHERE a.removed_at IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM note_changes c WHERE c.note_id = a.note_id
               AND c.kind = 'file_removed' AND c.detail->>'file' = a.id::text
         )",
    )
    .statement()
    .await?;
    Ok(())
}
