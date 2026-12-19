use crate::actions::{notes, read_note::body_chunks};
use crate::models::{AttentionRevision as Revision, Note};
use laravel::db::{self, col};
use serde_json::{Value, json};

pub(in crate::actions) fn schema() -> Value {
    let optional = json!({"type":["string","null"]});
    json!({"type":"array","items":{"type":"object","required":["recipient","recipient_name","revision","current","part","action","active","assigned","explicit","by","at","text_version","card_version","message","conversation_url","proposal","reply","reply_to_revision"],"properties":{
        "recipient":{"type":"integer"},"recipient_name":{"type":"string"},"revision":{"type":"integer"},"current":{"type":"boolean"},
        "part":{"type":"integer","minimum":0},"action":{"type":"string"},"active":{"type":"boolean"},"assigned":{"type":"boolean"},"explicit":{"type":"boolean"},
        "by":{"type":"object","required":["id","name","kind","client"],"properties":{
            "id":{"type":"integer"},"name":{"type":"string"},"kind":{"enum":["person","agent"]},"client":{"type":"string"}}},
        "at":{"type":"string","format":"date-time"},"text_version":{"type":"integer"},"card_version":{"type":"integer"},
        "message":optional,"conversation_url":optional,"proposal":optional,"reply":optional,
        "reply_to_revision":{"type":["integer","null"]},"snoozed_until":{"type":["string","null"],"format":"date","description":"Only for your own requests."}
    }}})
}

pub(in crate::actions) async fn entries(note: &Note, agent: i64, limit: usize) -> laravel::Result<Vec<Value>> {
    let current = Revision::current()
        .filter(col("ar.note_id").eq(note.id))
        .select(["ar.id"]);
    let answered = db::table("attention_revisions as answer").filter(
        col("answer.note_id").eq(note.id)
            & col("answer.recipient_id").eq(col("attention_revisions.recipient_id"))
            & col("answer.reply_to_revision").eq(col("attention_revisions.revision")),
    );
    let rows = Revision::query()
        .filter(
            Revision::note_id.eq(note.id)
                & (Revision::id.is_in(current) | Revision::reply_to_revision.is_not_null() | db::exists(answered)),
        )
        .order_by(Revision::recipient_id.asc())
        .order_by(Revision::revision.desc())
        .get()
        .await?;
    let members = notes::members(rows.iter().flat_map(|row| [row.recipient_id, row.author_id])).await?;
    let mut entries = Vec::new();
    let mut previous = None;
    for row in rows {
        let current = previous.replace(row.recipient_id) != Some(row.recipient_id);
        let author = &members[&row.author_id];
        let mut entry = json!({
            "recipient":row.recipient_id,"recipient_name":members[&row.recipient_id].name,
            "revision":row.revision,"current":current,"part":0,"action":row.action,
            "active":current && row.active,"assigned":row.assigned,"explicit":row.explicit,
            "by":{"id":author.id,"name":author.name,"kind":author.kind,"client":row.client},"at":row.created_at,
            "text_version":row.text_version,"card_version":row.card_version,
            "message":null,"conversation_url":null,"proposal":null,"reply":null,"reply_to_revision":row.reply_to_revision
        });
        if row.recipient_id == agent {
            entry["snoozed_until"] = json!(row.snoozed_until);
        }
        let mut part = entry.clone();
        let mut index = 0;
        let mut bytes = entry.to_string().len();
        for (field, value) in [
            ("message", row.message),
            ("conversation_url", row.conversation_url),
            ("proposal", row.proposal),
            ("reply", row.reply),
        ] {
            let Some(value) = value else { continue };
            for piece in body_chunks(&value) {
                let cost = json!(piece).to_string().len() - 2;
                if bytes + cost > limit {
                    entries.push(part);
                    index += 1;
                    part = entry.clone();
                    part["part"] = json!(index);
                    bytes = part.to_string().len();
                }
                bytes += cost;
                match &mut part[field] {
                    Value::String(text) => text.push_str(piece),
                    slot => *slot = json!(piece),
                }
            }
        }
        entries.push(part);
    }
    Ok(entries)
}
