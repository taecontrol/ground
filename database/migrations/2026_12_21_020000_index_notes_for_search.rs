use laravel::db::{self, Connection, Json};
use laravel::str::Uuid;

const BATCH_SIZE: i64 = 500;

#[derive(db::FromRow)]
struct PendingNote {
    id: Uuid,
    text_version: i32,
    title: String,
    body: String,
    tags: Json<Vec<String>>,
}

pub async fn migrate(db: &Connection) -> laravel::Result<()> {
    db.query(
        "ALTER TABLE notes
            ADD COLUMN IF NOT EXISTS search_vector tsvector,
            ADD COLUMN IF NOT EXISTS search_vector_version integer",
    )
    .statement()
    .await?;

    db.query(
        "CREATE OR REPLACE FUNCTION clear_stale_note_search_vector() RETURNS trigger AS $$
         BEGIN
             IF NEW.text_version IS DISTINCT FROM OLD.text_version
                AND NEW.search_vector_version IS NOT DISTINCT FROM OLD.search_vector_version THEN
                 NEW.search_vector := NULL;
                 NEW.search_vector_version := NULL;
             END IF;
             RETURN NEW;
         END;
         $$ LANGUAGE plpgsql",
    )
    .statement()
    .await?;

    db.query("DROP TRIGGER IF EXISTS notes_clear_stale_search_vector ON notes")
        .statement()
        .await?;
    db.query(
        "CREATE TRIGGER notes_clear_stale_search_vector
            BEFORE UPDATE ON notes
            FOR EACH ROW
            EXECUTE FUNCTION clear_stale_note_search_vector()",
    )
    .statement()
    .await?;

    let mut after: Option<Uuid> = None;
    loop {
        let rows: Vec<PendingNote> = match after {
            Some(cursor) => {
                db::query!(
                    db,
                    "SELECT id, text_version, title, body, tags
                        FROM notes
                        WHERE id > {cursor}
                          AND search_vector_version IS DISTINCT FROM text_version
                        ORDER BY id ASC
                        LIMIT {BATCH_SIZE}"
                )
                .select_as()
                .await?
            }
            None => {
                db::query!(
                    db,
                    "SELECT id, text_version, title, body, tags
                        FROM notes
                        WHERE search_vector_version IS DISTINCT FROM text_version
                        ORDER BY id ASC
                        LIMIT {BATCH_SIZE}"
                )
                .select_as()
                .await?
            }
        };
        if rows.is_empty() {
            break;
        }
        after = rows.last().map(|row| row.id);
        for row in rows {
            crate::actions::search::index_in(db, row.id, row.text_version, &row.title, &row.body, &row.tags.0).await?;
        }
    }

    db.query("DROP INDEX CONCURRENTLY IF EXISTS notes_search_vector_idx")
        .statement()
        .await?;
    db.query(
        "CREATE INDEX CONCURRENTLY notes_search_vector_idx
            ON notes USING GIN (search_vector)
            WHERE trashed_at IS NULL",
    )
    .statement()
    .await?;

    db.query("DROP INDEX CONCURRENTLY IF EXISTS notes_unindexed_search_idx")
        .statement()
        .await?;
    db.query(
        "CREATE INDEX CONCURRENTLY notes_unindexed_search_idx
            ON notes (id)
            WHERE trashed_at IS NULL AND search_vector IS NULL",
    )
    .statement()
    .await?;

    db.query("DROP INDEX CONCURRENTLY IF EXISTS notes_tags_idx")
        .statement()
        .await?;
    db.query(
        "CREATE INDEX CONCURRENTLY notes_tags_idx
            ON notes USING GIN (tags)
            WHERE trashed_at IS NULL",
    )
    .statement()
    .await?;

    Ok(())
}
