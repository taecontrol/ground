use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("attention_revisions", |table| {
            table.big_integer("id").primary();
            table.foreign(["id"]).references("note_changes", ["position"]).cascade_on_delete();
            table.foreign_uuid("note_id").references("notes").cascade_on_delete();
            table.foreign_id("recipient_id").references("members");
            table.integer("revision");
            table.unique(["note_id", "recipient_id", "revision"]);
            table.index(["recipient_id", "note_id"]);
            table.enumeration("action", [
                "requested", "updated", "saved", "snoozed", "processed", "withdrawn", "replied",
                "assigned", "unassigned", "completed"
            ]);
            table.boolean("active");
            table.boolean("assigned");
            table.boolean("explicit");
            table.string("message").length(1000).nullable();
            table.text("conversation_url").nullable();
            table.string("proposal").length(2000).nullable();
            table.date("snoozed_until").nullable();
            table.string("reply").length(1000).nullable();
            table.integer("reply_to_revision").nullable();
            table.integer("text_version");
            table.integer("card_version");
            table.foreign_id("author_id").references("members");
            table.string("client");
            table.foreign_id("credential_id").nullable();
            table.foreign(["credential_id", "author_id", "client"])
                .references("credentials", ["id", "agent_id", "name"]);
            table.timestamps();
            table.check("attention_client_has_source", db::raw!("credential_id IS NOT NULL OR client = 'web'"));
            table.check("attention_link_length", db::raw!("octet_length(conversation_url) <= 2048"));
            table.check("attention_revision_positive", db::raw!("revision > 0"));
            table.check("attention_active_reasons", db::raw!("active = (assigned OR explicit)"));
            table.check("attention_reply_answers_request", db::raw!(
                "(action = 'replied' AND NOT active AND reply IS NOT NULL AND reply_to_revision IS NOT NULL
                     AND reply_to_revision = revision - 1 AND message IS NULL AND proposal IS NULL
                     AND conversation_url IS NULL AND snoozed_until IS NULL)
                 OR (action <> 'replied' AND reply IS NULL AND reply_to_revision IS NULL)"
            ));
        })
        .await?;
    tx.schema()
        .alter("attention_revisions", |table| {
            table.foreign(["note_id", "recipient_id", "reply_to_revision"])
                .references("attention_revisions", ["note_id", "recipient_id", "revision"])
                .name("attention_answered_revision");
        })
        .await
}
