use std::fmt::Write as _;
use std::path::Path;

use base64::{Engine, engine::general_purpose::STANDARD};
use laravel::db;
use laravel::http::UploadedFile;
use laravel::model::create;
use laravel::prelude::*;
use laravel::storage;
use laravel::str::{self, Uuid};
use laravel::validation::ValidationError;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::io::AsyncReadExt;

use super::attachments::{self, Staged};
use super::catalog::{Output, envelope, failure, invalid, positive_integer, retryable};
use super::notes::{self, Rejected};
use crate::access::credentials::{AgentPermit, Transfer, TransferTicket};
use crate::access::{NoteAccess, NoteStamp, Refusal};
use crate::models::{Attachment, Community, Note, Receipt};

const INLINE_BYTES: usize = 256 * 1024;
const INLINE_ENCODED_LIMIT: usize = INLINE_BYTES.div_ceil(3) * 4;
const LONGEST_NAME: usize = 255;
const SNIFFED: usize = 8192;

const DESCRIPTION: &str = "Attach a file to a note in a writable Space. Pass content (base64, up to 256 KiB decoded) to attach directly, or sha256 (64-character hex SHA-256 digest) to receive a temporary upload_url valid for fifteen minutes. POST the file as multipart/form-data field 'file' (up to 25 MiB; larger bodies return 413) to upload_url without credentials. Keep upload_url private. Generate a fresh retry_key UUID per attachment and reuse it with the same input if a reply is lost, even across connections of this agent. On upload_expired call attach_file again. Text and card versions stay unchanged.";

pub(super) fn input() -> Value {
    json!({
        "type": "object",
        "required": ["number", "name"],
        "oneOf": [{"required": ["content"]}, {"required": ["sha256"]}],
        "additionalProperties": false,
        "properties": {
            "number": {"type": "integer", "minimum": 1},
            "name": {"type": "string", "minLength": 1, "maxLength": LONGEST_NAME},
            "content": {"type": "string", "description": "Base64-encoded file bytes, up to 256 KiB decoded."},
            "sha256": {"type": "string", "pattern": "^[0-9a-fA-F]{64}$", "description": "SHA-256 hex digest of the file bytes to upload to upload_url."},
            "retry_key": {"type": "string", "format": "uuid"}
        }
    })
}

pub(super) fn tool() -> Value {
    json!({
        "title": "Attach file",
        "description": DESCRIPTION,
        "outputSchema": {
            "type": "object",
            "properties": {
                "spaces": {"type": "array", "items": {"type": "object", "required": ["id"],
                    "properties": {"id": {"type": "string", "format": "uuid"}}}},
                "file": {"type": ["object", "null"], "required": ["id"],
                    "properties": {"id": {"type": "string", "format": "uuid"}}},
                "upload_url": {"type": ["string", "null"], "format": "uri"}
            }
        }
    })
}

pub(crate) struct PendingUpload {
    ticket: TransferTicket,
    space: Uuid,
    bytes: Vec<u8>,
}

impl PendingUpload {
    pub(super) async fn finish(self) -> laravel::Result<Value> {
        let Transfer::Upload { name, .. } = self.ticket.transfer() else {
            return expired_result().await;
        };
        let id = str::uuid7();
        let size = self.bytes.len() as u64;
        let content_type =
            infer::get(&self.bytes[..self.bytes.len().min(SNIFFED)]).map(|kind| kind.mime_type().to_owned());
        let staged = Staged {
            id,
            name: name.clone(),
            size,
            content_type,
        };
        let disk = storage::disk(Attachment::DISK)?;
        disk.put(&Attachment::path(id), self.bytes).await?;
        publish(&self.ticket, self.space, staged, &disk).await
    }
}

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Output> {
    let Some(number) = positive_integer(&args["number"]) else {
        return Ok(Output::Ready(invalid(result, "number")));
    };
    let (note, access) = match permit.for_edit(number).await {
        Ok(pair) => pair,
        Err(error) if matches!(error.downcast_ref::<Refusal>(), Some(Refusal::NotFound)) => {
            return Ok(Output::Ready(failure(result, "not_found", "number")));
        }
        Err(error) => return Err(error),
    };
    if permit.expired() {
        return Ok(Output::Ready(expired(result)));
    }
    let space = note.space_id;
    result["spaces"] = json!([{"id": space}]);

    let retry_key = match args.get("retry_key") {
        None => None,
        Some(value) => match parse_uuid(value) {
            Some(id) => Some(id),
            None => return Ok(Output::Ready(invalid(result, "retry_key"))),
        },
    };
    let Some(name) = args["name"]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.chars().count() <= LONGEST_NAME)
        .map(str::to_owned)
    else {
        return Ok(Output::Ready(invalid(result, "name")));
    };

    let (sha256, inline_bytes) = match (args.get("content"), args.get("sha256")) {
        (Some(value), None) => {
            let Some(raw) = value.as_str().filter(|s| s.len() <= INLINE_ENCODED_LIMIT) else {
                return Ok(Output::Ready(invalid(result, "content")));
            };
            let Ok(bytes) = STANDARD.decode(raw) else {
                return Ok(Output::Ready(invalid(result, "content")));
            };
            if bytes.len() > INLINE_BYTES {
                return Ok(Output::Ready(invalid(result, "content")));
            }
            (sha256_hex(&bytes), Some(bytes))
        }
        (None, Some(value)) => {
            let Some(hex) = value
                .as_str()
                .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
                .map(str::to_ascii_lowercase)
            else {
                return Ok(Output::Ready(invalid(result, "sha256")));
            };
            (hex, None)
        }
        (Some(_), Some(_)) => return Ok(Output::Ready(invalid(result, "content"))),
        (None, None) => return Ok(Output::Ready(invalid(result, "arguments"))),
    };

    match admit_write(note, &access, number, &name, &sha256, retry_key, result).await? {
        Preflight::Replay { file, mut result } => {
            result["file"] = json!({"id": file});
            Ok(Output::Ready(result))
        }
        Preflight::Refused(body) => Ok(Output::Ready(body)),
        Preflight::Write { mut result, .. } => {
            let key = retry_key.unwrap_or_else(Uuid::new_v4);
            let transfer = Transfer::Upload {
                number,
                name,
                sha256,
                key,
            };
            if let Some(bytes) = inline_bytes {
                let ticket = permit.ticket(transfer);
                return Ok(Output::Upload(PendingUpload { ticket, space, bytes }));
            }
            result["upload_url"] = json!(permit.transfer_url(transfer)?);
            Ok(Output::Ready(result))
        }
    }
}

#[laravel::input]
#[validate(anyone)]
struct UploadForm {
    #[validate(required, max_kilobytes(25600))]
    file: UploadedFile,
}

pub(crate) async fn upload(ticket: TransferTicket, request: Request) -> laravel::Result<Value> {
    let Transfer::Upload {
        number,
        name,
        sha256,
        key,
    } = ticket.transfer().clone()
    else {
        return expired_result().await;
    };

    enum Step {
        Store { space: Uuid, result: Value },
        Replay { file: Uuid, result: Value },
        Refused(Value),
    }

    let step = db::transaction(async |_| {
        let result = blank_result().await?;
        let Some(permit) = ticket.redeem().await? else {
            return Ok(Step::Refused(expired(result)));
        };
        match preflight(&permit, number, &name, &sha256, Some(key), result).await? {
            Preflight::Write { note, result, .. } => Ok(Step::Store {
                space: note.space_id,
                result,
            }),
            Preflight::Replay { file, result } => Ok(Step::Replay { file, result }),
            Preflight::Refused(body) => Ok(Step::Refused(body)),
        }
    })
    .await?;

    let (space, existing, result) = match step {
        Step::Refused(body) => return Ok(body),
        Step::Replay { file, result } => (None, Some(file), result),
        Step::Store { space, result } => (Some(space), None, result),
    };

    let Some(file) = valid_file(&request).await? else {
        return Ok(invalid(result, "file"));
    };
    if file_sha256(file.path()).await? != sha256 {
        return Ok(invalid(result, "file"));
    }

    if let Some(file_id) = existing {
        let mut result = result;
        result["file"] = json!({"id": file_id});
        return Ok(result);
    }

    let space = space.ok_or_else(|| laravel::abort(500))?;
    let id = str::uuid7();
    let disk = storage::disk(Attachment::DISK)?;
    file.store_as("", Attachment::path(id)).disk(Attachment::DISK).await?;
    let staged = Staged {
        id,
        name,
        size: file.size(),
        content_type: file.content_type().map(str::to_owned),
    };
    publish(&ticket, space, staged, &disk).await
}

pub async fn publish(
    ticket: &TransferTicket,
    space: Uuid,
    staged: Staged,
    disk: &storage::Disk,
) -> laravel::Result<Value> {
    let Transfer::Upload {
        number,
        name,
        sha256,
        key,
    } = ticket.transfer()
    else {
        let _ = disk.delete(&Attachment::path(staged.id)).await;
        return expired_result().await;
    };

    enum Outcome {
        Created(Value),
        Replay(Value),
        Refused(Value),
    }

    let staged_id = staged.id;
    let committed = db::transaction(async |_| {
        let result = blank_result().await?;
        let Some(permit) = ticket.redeem().await? else {
            return Ok(Outcome::Refused(expired(result)));
        };
        match preflight(&permit, *number, name, sha256, Some(*key), result).await? {
            Preflight::Write {
                note,
                stamp,
                mut result,
            } => {
                let (key_digest, input_digest) = digests(stamp.author, *key, *number, name, sha256);
                let attachment = attachments::record(&note, staged.clone(), stamp).await?;
                create!(Receipt {
                    key_digest,
                    input_digest,
                    note_id: note.id,
                    attachment_id: attachment.id,
                    text_version: note.text_version,
                    seen_text: note.text_version,
                    wrote: true,
                })
                .await?;
                result["file"] = json!({"id": attachment.id});
                Ok(Outcome::Created(result))
            }
            Preflight::Replay { file, mut result } => {
                result["file"] = json!({"id": file});
                Ok(Outcome::Replay(result))
            }
            Preflight::Refused(body) => Ok(Outcome::Refused(body)),
        }
    })
    .await;

    match committed {
        Ok(Outcome::Created(body)) => Ok(body),
        Ok(Outcome::Replay(body) | Outcome::Refused(body)) => {
            let _ = disk.delete(&Attachment::path(staged_id)).await;
            Ok(body)
        }
        Err(error) if receipt_key_conflict(&error) => {
            let _ = disk.delete(&Attachment::path(staged_id)).await;
            let mut result = blank_result().await?;
            result["spaces"] = json!([{"id": space}]);
            Ok(failure(result, "retry_key_conflict", "retry_key"))
        }
        Err(error) => Err(error),
    }
}

pub(crate) async fn expired_result() -> laravel::Result<Value> {
    Ok(expired(blank_result().await?))
}

enum Preflight {
    Write {
        note: Box<Note>,
        stamp: NoteStamp,
        result: Value,
    },
    Replay {
        file: Uuid,
        result: Value,
    },
    Refused(Value),
}

async fn preflight(
    permit: &AgentPermit,
    number: i64,
    name: &str,
    sha256: &str,
    retry_key: Option<Uuid>,
    mut result: Value,
) -> laravel::Result<Preflight> {
    let (note, access) = match permit.for_edit(number).await {
        Ok(pair) => pair,
        Err(error) if matches!(error.downcast_ref::<Refusal>(), Some(Refusal::NotFound)) => {
            return Ok(Preflight::Refused(failure(result, "not_found", "number")));
        }
        Err(error) => return Err(error),
    };
    if permit.expired() {
        return Ok(Preflight::Refused(expired(result)));
    }
    result["spaces"] = json!([{"id": note.space_id}]);
    admit_write(note, &access, number, name, sha256, retry_key, result).await
}

async fn admit_write(
    note: Note,
    access: &NoteAccess,
    number: i64,
    name: &str,
    sha256: &str,
    retry_key: Option<Uuid>,
    mut result: Value,
) -> laravel::Result<Preflight> {
    if let Some(key) = retry_key {
        let (key_digest, input_digest) = digests(access.author(), key, number, name, sha256);
        match notes::receipt(&key_digest, &input_digest).await {
            Ok(Some(receipt)) => {
                return Ok(match (receipt.note_id, receipt.attachment_id) {
                    (Some(note_id), Some(file)) if note_id == note.id => Preflight::Replay { file, result },
                    _ => {
                        result["spaces"] = json!([]);
                        Preflight::Refused(failure(result, "not_found", "number"))
                    }
                });
            }
            Ok(None) => {}
            Err(error) if error.downcast_ref::<Rejected>().is_some() => {
                return Ok(Preflight::Refused(failure(result, "retry_key_conflict", "retry_key")));
            }
            Err(error) => return Err(error),
        }
    }
    let Some(stamp) = access.write_stamp() else {
        return Ok(Preflight::Refused(failure(result, "read_only", "number")));
    };
    Ok(Preflight::Write {
        note: Box::new(note),
        stamp,
        result,
    })
}

async fn blank_result() -> laravel::Result<Value> {
    let community = Community::query().first().await?.map(|c| c.name).unwrap_or_default();
    let mut result = envelope(community);
    result["file"] = Value::Null;
    result["upload_url"] = Value::Null;
    Ok(result)
}

fn expired(result: Value) -> Value {
    retryable(result, "upload_expired", "ticket")
}

async fn valid_file(request: &Request) -> laravel::Result<Option<UploadedFile>> {
    match request.validate::<UploadForm>().await {
        Ok(form) => Ok(Some(form.file)),
        Err(ValidationError::Invalid(_)) => Ok(None),
        Err(ValidationError::Failed(error)) => Err(error),
    }
}

fn digests(agent: i64, key: Uuid, number: i64, name: &str, sha256: &str) -> (Vec<u8>, Vec<u8>) {
    (
        notes::digest(&("attach", agent, key)),
        notes::digest(&(number, name, sha256)),
    )
}

fn parse_uuid(value: &Value) -> Option<Uuid> {
    Uuid::parse_str(value.as_str().filter(|raw| raw.len() == 36)?).ok()
}

fn sha256_hex(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

async fn file_sha256(path: &Path) -> std::io::Result<String> {
    let mut file = tokio::fs::File::open(path).await?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buffer).await?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex(&hasher.finalize()))
}

fn hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

fn receipt_key_conflict(error: &laravel::Error) -> bool {
    let Some(db::DatabaseError::Database(detail)) = error.downcast_ref::<db::DatabaseError>() else {
        return false;
    };
    detail.constraint.as_deref() == Some("receipts_key_digest_unique")
}
