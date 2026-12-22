use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        "ALTER TABLE notes
            ADD COLUMN embedding_model bytea,
            ADD COLUMN embedding_dimensions integer,
            ADD COLUMN embedding_vectors bytea,
            ADD COLUMN embedding_attempt timestamptz",
    ).statement().await?;
    tx.query(
        "CREATE FUNCTION clear_note_embeddings() RETURNS trigger AS $$
         BEGIN
             NEW.embedding_model := NULL;
             NEW.embedding_dimensions := NULL;
             NEW.embedding_vectors := NULL;
             NEW.embedding_attempt := NULL;
             RETURN NEW;
         END;
         $$ LANGUAGE plpgsql",
    ).statement().await?;
    tx.query(
        "CREATE TRIGGER notes_clear_embeddings BEFORE UPDATE OF text_version, trashed_at ON notes
            FOR EACH ROW WHEN (NEW.text_version IS DISTINCT FROM OLD.text_version
                OR NEW.trashed_at IS DISTINCT FROM OLD.trashed_at)
            EXECUTE FUNCTION clear_note_embeddings()",
    ).statement().await?;
    Ok(())
}
