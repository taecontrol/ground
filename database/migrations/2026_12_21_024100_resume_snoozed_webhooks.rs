use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        "CREATE OR REPLACE FUNCTION direct_agent_deliveries() RETURNS trigger AS $$
         DECLARE
             through_revision integer := COALESCE(NEW.reply_to_revision, NEW.revision);
             contributors bigint[];
             earliest bigint;
             latest bigint;
             notify boolean;
             pending bigint;
             recipient_hook uuid;
             note_number bigint;
         BEGIN
             SELECT array_agg(DISTINCT r.author_id), min(r.id), max(r.id)
             INTO contributors, earliest, latest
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

             IF NOT NEW.active OR (NEW.action = 'snoozed' AND NEW.snoozed_until <= NEW.created_at::date) THEN
                 latest := NULL;
             END IF;
             notify := latest IS NOT NULL AND (latest = NEW.id OR NEW.action = 'snoozed');
             IF pending IS NOT NULL AND (latest IS NULL OR latest < pending OR notify) THEN
                 DELETE FROM webhook_deliveries WHERE webhook_id = recipient_hook AND attention_id = pending;
             END IF;
             IF NEW.action = 'replied' THEN
                 DELETE FROM webhook_deliveries d USING webhooks w
                 WHERE d.attention_id = NEW.id AND d.webhook_id = w.id
                   AND (contributors IS NULL OR w.member_id <> ALL(contributors));
             ELSE
                 DELETE FROM webhook_deliveries WHERE attention_id = NEW.id
                   AND (webhook_id IS DISTINCT FROM recipient_hook OR NOT notify);
                 IF notify AND NEW.snoozed_until > NEW.created_at::date THEN
                     UPDATE webhook_deliveries
                     SET attention_id = earliest, due_at = NEW.snoozed_until::timestamp,
                         expires_at = NEW.snoozed_until::timestamp + interval '24 hours'
                     WHERE attention_id = NEW.id;
                 ELSIF notify AND pending IS NOT NULL THEN
                     UPDATE webhook_deliveries SET attention_id = pending WHERE attention_id = NEW.id;
                 END IF;
             END IF;
             RETURN NEW;
         END;
         $$ LANGUAGE plpgsql",
    ).statement().await?;
    Ok(())
}
