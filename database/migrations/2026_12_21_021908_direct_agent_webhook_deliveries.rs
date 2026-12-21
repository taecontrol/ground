use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        "ALTER TABLE webhook_deliveries ADD COLUMN attention_id bigint
         REFERENCES attention_revisions(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED",
    ).statement().await?;
    tx.query("CREATE INDEX pending_agent_attention ON webhook_deliveries (attention_id) WHERE attention_id IS NOT NULL").statement().await?;
    tx.query(
        "DELETE FROM webhook_deliveries d USING webhooks w, agents a
         WHERE d.webhook_id = w.id AND w.member_id = a.member_id",
    ).statement().await?;
    tx.query(
        "CREATE FUNCTION agent_delivery_candidate() RETURNS trigger AS $$
         BEGIN
             IF EXISTS (SELECT 1 FROM webhooks w JOIN people p ON p.member_id = w.member_id
                        WHERE w.id = NEW.webhook_id) THEN
                 RETURN NEW;
             END IF;
             IF NEW.kind NOT IN ('attention_changed','replied') THEN
                 RETURN NULL;
             END IF;
             SELECT last INTO STRICT NEW.attention_id FROM change_counter WHERE id = 1;
             RETURN NEW;
         END;
         $$ LANGUAGE plpgsql",
    ).statement().await?;
    tx.query(
        "CREATE TRIGGER agent_delivery_candidate BEFORE INSERT ON webhook_deliveries
         FOR EACH ROW EXECUTE FUNCTION agent_delivery_candidate()",
    ).statement().await?;
    tx.query(
        "CREATE FUNCTION cancel_trashed_requests() RETURNS trigger AS $$
         BEGIN
             DELETE FROM webhook_deliveries
             WHERE space_id = NEW.space_id AND number = NEW.number
               AND attention_id IS NOT NULL AND kind = 'attention_changed';
             RETURN NEW;
         END;
         $$ LANGUAGE plpgsql",
    ).statement().await?;
    tx.query(
        "CREATE TRIGGER cancel_trashed_requests AFTER UPDATE OF trashed_at ON notes
         FOR EACH ROW WHEN (NEW.trashed_at IS NOT NULL) EXECUTE FUNCTION cancel_trashed_requests()",
    ).statement().await?;
    tx.query(
        "CREATE FUNCTION direct_agent_deliveries() RETURNS trigger AS $$
         DECLARE
             through_revision integer := COALESCE(NEW.reply_to_revision, NEW.revision);
             contributors bigint[];
             latest bigint;
             pending bigint;
             recipient_hook uuid;
             note_number bigint;
         BEGIN
             SELECT array_agg(DISTINCT r.author_id), max(r.id) INTO contributors, latest
             FROM attention_revisions r
             LEFT JOIN attention_revisions p ON p.note_id = r.note_id AND p.recipient_id = r.recipient_id
                AND p.revision = r.revision - 1
             WHERE r.note_id = NEW.note_id AND r.recipient_id = NEW.recipient_id AND r.revision <= through_revision
               AND r.author_id <> NEW.recipient_id
               AND (r.action IN ('requested','assigned') OR (r.action = 'updated'
                    AND (r.message, r.proposal) IS DISTINCT FROM (p.message, p.proposal)))
               AND NOT EXISTS (
                    SELECT 1 FROM attention_revisions later
                    WHERE later.note_id = r.note_id AND later.recipient_id = r.recipient_id
                      AND later.revision > r.revision AND later.revision <= through_revision
                      AND NOT (CASE WHEN r.action = 'assigned' THEN later.assigned ELSE later.explicit END)
               );

             SELECT id INTO recipient_hook FROM webhooks
             WHERE member_id = NEW.recipient_id AND removed_at IS NULL;
             SELECT number INTO note_number FROM notes WHERE id = NEW.note_id;
             SELECT attention_id INTO pending FROM webhook_deliveries
             WHERE webhook_id = recipient_hook AND number = note_number AND kind = 'attention_changed'
               AND attention_id < NEW.id;

             IF NOT NEW.active OR NEW.snoozed_until > NEW.created_at::date THEN
                 latest := NULL;
             END IF;
             IF pending IS NOT NULL AND (latest IS NULL OR latest < pending OR latest = NEW.id) THEN
                 DELETE FROM webhook_deliveries WHERE webhook_id = recipient_hook AND attention_id = pending;
             END IF;
             IF NEW.action = 'replied' THEN
                 DELETE FROM webhook_deliveries d USING webhooks w
                 WHERE d.attention_id = NEW.id AND d.webhook_id = w.id
                   AND (contributors IS NULL OR w.member_id <> ALL(contributors));
             ELSE
                 DELETE FROM webhook_deliveries WHERE attention_id = NEW.id
                   AND (webhook_id IS DISTINCT FROM recipient_hook OR latest IS DISTINCT FROM NEW.id);
                 IF pending IS NOT NULL AND latest = NEW.id THEN
                     UPDATE webhook_deliveries SET attention_id = pending WHERE attention_id = NEW.id;
                 END IF;
             END IF;
             RETURN NEW;
         END;
         $$ LANGUAGE plpgsql",
    ).statement().await?;
    tx.query(
        "CREATE TRIGGER direct_agent_deliveries AFTER INSERT ON attention_revisions
         FOR EACH ROW EXECUTE FUNCTION direct_agent_deliveries()",
    ).statement().await?;
    Ok(())
}
