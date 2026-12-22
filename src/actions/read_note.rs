use super::catalog::{Output, failure, invalid, paginate, positive_integer, spaces_schema};
use super::{attachments, attention, citations, citations::Citable, notes};
use crate::access::credentials::{AgentPermit, Transfer};
use crate::models::Attachment;
use crate::support::secrets;
use base64::engine::general_purpose::STANDARD;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use laravel::{storage, str::Uuid};
use serde_json::{Value, json};
use std::borrow::Cow;

const DESCRIPTION: &str = "Read a note by number from search_notes or a board. Use its text_version for edits, card_version for card changes and both for deletion. The first Space owns the note. Others supplied links on this page. Repeat the arguments with next_cursor as cursor until null. On stale_cursor, discard all pages and restart. Join body, tags, files, citations, cited_by and attention in order.\nFor attention, use the current revision per recipient, or zero if absent. Join non-null message, proposal, conversation_url and reply fragments by recipient and revision in part order. Match reply_to_revision to that recipient's request. Verify who replied and the exact proposal before acting.\nFor an attachment, pass number and file (ID from note.files). Up to 256 KiB, join file.content across pages before decoding base64 if indicated. For larger files, GET file.download without credentials within five minutes. Keep this link private. Anyone with it can read the file while you retain access. Request a new link if expired. Missing or inaccessible notes and files return not_found.";

pub(super) fn card_schema() -> Value {
    json!({"type":["object","null"],"required":["state","assignee","due","external_reference"],"properties":{
        "state":{"type":"integer","description":"Column ID in this Space, as returned by list_spaces."},
        "assignee":{"type":"object","required":["id","name","kind"],"properties":{
            "id":{"type":"integer"},"name":{"type":"string"},"kind":{"enum":["person","agent"]}}},
        "due":{"type":["string","null"],"format":"date"},"external_reference":{"type":["string","null"]}
    }})
}

pub(super) fn tool() -> Value {
    let writer = json!({"type":"object","required":["name","kind","client"],"properties":{
        "name":{"type":"string"},"kind":{"enum":["person","agent"]},"client":{"type":"string"}
    }});
    let card = card_schema();
    let file = json!({"type":"object","required":["id","name","size","by","at","opens","picture"],"properties":{
        "id":{"type":"string","format":"uuid"},"name":{"type":"string"},"size":{"type":"integer"},
        "by":writer,"at":{"type":"string"},"opens":{"type":"boolean"},"picture":{"type":"boolean"}
    }});
    let properties = json!({
        "number":{"type":"integer"},"title":{"type":"string"},"body":{"type":"string"},
        "tags":{"type":"array","items":{"type":"string"}},
        "origin":writer,"created_at":{"type":"string"},"by":writer,"at":{"type":"string"},
        "text_version":{"type":"integer"},"card_version":{"type":"integer"},"card":card,
        "files":{"type":"array","items":file},"attention":attention::read::schema(),
        "citations":{"type":"array","items":{"type":"object","required":["number","title"],
            "properties":{"number":{"type":"integer"},"title":{"type":["string","null"]}}}},
        "cited_by":{"type":"array","items":{"type":"object","required":["number","title","space","space_name"],
            "properties":{"number":{"type":"integer"},"title":{"type":"string"},"space":{"type":"string","format":"uuid"},"space_name":{"type":"string"}}}}
    });
    json!({
        "title":"Read note","description":DESCRIPTION,
        "outputSchema":{"type":"object","properties":{
            "spaces":spaces_schema(),
            "note":{"type":["object","null"],"required":properties.as_object().unwrap().keys().collect::<Vec<_>>(),"properties":properties}
        }}
    })
}

pub(super) fn file_schema() -> Value {
    json!({"type":"object","required":["id","name","size","encoding","content","download"],"properties":{
        "id":{"type":"string","format":"uuid"},"name":{"type":"string"},"size":{"type":"integer"},
        "encoding":{"enum":["utf8","base64",null]},"content":{"type":["string","null"]},
        "download":{"type":["string","null"],"format":"uri","description":"Temporary download URL when content is null."}
    }})
}

pub(crate) struct FilePage {
    result: Value,
    args: Value,
    metadata: Value,
    id: Uuid,
    revision: String,
}

impl FilePage {
    pub(crate) async fn read(self) -> laravel::Result<Value> {
        let bytes = storage::disk(Attachment::DISK)?
            .get_with_limit(&Attachment::path(self.id), INLINE_BYTES)
            .await?;
        let (encoding, data) = match std::str::from_utf8(&bytes) {
            Ok(text) => ("utf8", Cow::Borrowed(text)),
            Err(_) => ("base64", Cow::Owned(STANDARD.encode(&bytes))),
        };
        let mut file = self.metadata;
        file["encoding"] = json!(encoding);
        let mut content = String::new();
        let items = body_chunks(&data).map(|chunk| ("content", json!(chunk), None));
        let mut result = paginate(
            &self.args,
            self.result,
            &self.revision,
            file.to_string().len() + 8,
            items,
            |_, item| {
                content.push_str(item.as_str().unwrap());
            },
        );
        if result["error"].is_null() {
            file["content"] = Value::String(content);
            result["file"] = file;
        }
        Ok(result)
    }
}

const INLINE_BYTES: u64 = 256 * 1024;

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Output> {
    let Some(number) = positive_integer(&args["number"]) else {
        return Ok(Output::Ready(invalid(result, "number")));
    };
    let Some((space, note)) = permit.read_note(number).await? else {
        return Ok(Output::Ready(failure(result, "not_found", "number")));
    };
    if let Some(value) = args.get("file") {
        let Some(id) = value
            .as_str()
            .filter(|s| s.len() == 36)
            .and_then(|s| Uuid::parse_str(s).ok())
        else {
            return Ok(Output::Ready(invalid(result, "file")));
        };
        let Some(file) = attachments::active(&note, id).await? else {
            return Ok(Output::Ready(failure(result, "not_found", "number")));
        };
        result["spaces"] = json!([{"id":space.id,"name":space.name}]);
        let metadata = json!({"id":id,"name":file.name,"size":file.size,"encoding":null,"content":null,
            "download":null});
        if file.size > INLINE_BYTES as i64 {
            if args.get("cursor").is_some() {
                return Ok(Output::Ready(invalid(result, "cursor")));
            }
            result["file"] = metadata;
            result["file"]["download"] = json!(permit.transfer_url(Transfer::Download {
                number,
                file: id,
                revision: (file.restorations > 0).then_some(file.restorations),
            })?);
            return Ok(Output::Ready(result));
        }
        let mut key = format!("file:{}:{id}", permit.agent());
        if file.restorations > 0 {
            key.push_str(&format!(":{}", file.restorations));
        }
        let revision = URL_SAFE_NO_PAD.encode(secrets::digest(&key));
        return Ok(Output::File(FilePage {
            result,
            args: args.clone(),
            metadata,
            id,
            revision,
        }));
    }
    let members = notes::members([note.created_by, note.text_by].into_iter().chain(note.assignee)).await?;
    let citations = citations::targets(permit.readable_spaces(), &note.body).await?;
    let mut cited_by = citations::citers(permit.readable_spaces(), number).await?;
    cited_by.sort_unstable_by_key(|item| item.number);
    let files = attachments::of(&note).await?;
    let card = notes::cards::Card::of(&note, &members);
    let mut page = json!({
        "number":number,"title":note.title,"body":"","tags":[],"files":[],"citations":[],"cited_by":[],"attention":[],
        "origin":notes::writer(&members,note.created_by,note.created_client.clone()),"created_at":note.created_at,
        "by":notes::writer(&members,note.text_by,note.text_client.clone()),"at":note.text_at,
        "text_version":note.text_version,"card_version":card.version,"card":card.value
    });
    result["spaces"] = json!([{"id":space.id,"name":space.name}]);
    let limit = super::catalog::PAGE_BYTES.saturating_sub(page.to_string().len() + result.to_string().len() + 80);
    let attention = attention::read::entries(&note, permit.agent(), limit).await?;
    let snapshot = serde_json::to_string(&(
        permit.agent(),
        &result["spaces"],
        &page,
        &note.tags.0,
        &files,
        &citations,
        &cited_by,
        &attention,
    ))?;
    let revision = URL_SAFE_NO_PAD.encode(secrets::digest(&snapshot));
    let items = body_chunks(&note.body)
        .map(|chunk| ("body", json!(chunk), None))
        .chain(note.tags.0.iter().map(|v| ("tags", json!(v), None)))
        .chain(attention.into_iter().map(|v| ("attention", v, None)))
        .chain(files.iter().map(|v| ("files", json!(v.details), None)))
        .chain(citations.iter().map(|(number, target)| {
            let title = target.as_ref().map(|n| &n.title);
            (
                "citations",
                json!({"number":number,"title":title}),
                target.as_ref().map(source),
            )
        }))
        .chain(cited_by.iter().map(|v| ("cited_by", json!(v), Some(source(v)))));
    let mut text = String::new();
    let mut result = paginate(args, result, &revision, page.to_string().len(), items, |field, item| {
        if field == "body" {
            text.push_str(item.as_str().unwrap());
        } else {
            page[field].as_array_mut().unwrap().push(item);
        }
    });
    if result["error"].is_null() {
        page["body"] = Value::String(text);
        result["note"] = page;
    }
    Ok(Output::Ready(result))
}

fn source(note: &Citable) -> Value {
    json!({"id":note.space,"name":note.space_name})
}

pub(super) fn body_chunks(mut body: &str) -> impl Iterator<Item = &str> {
    std::iter::from_fn(move || {
        if body.is_empty() {
            return None;
        }
        let (chunk, rest) = body.split_at(body.floor_char_boundary(1024));
        body = rest;
        Some(chunk)
    })
}
