use super::Change;
use crate::access::NoteAccess;
use crate::actions::catalog::{
    failure, invalid, non_negative_integer, positive_integer, space_ids_schema, stale_card, stale_text,
};
use crate::models::{AttentionRevision, Note};
use laravel::time::civil::Date;
use serde_json::{Value, json};

const MESSAGE: usize = 1000;
const PROPOSAL: usize = 2000;
const REPLY: usize = 1000;
const LINK_BYTES: usize = 2048;

#[derive(Clone, Copy)]
pub enum Act {
    Request,
    Update,
    Withdraw,
    Process,
    Snooze,
    Reply,
}

enum Plan {
    Request {
        message: Option<String>,
        link: Option<String>,
        proposal: Option<String>,
    },
    Update {
        message: Option<Option<String>>,
        link: Option<Option<String>>,
        proposal: Option<Option<String>>,
    },
    Withdraw,
    Process,
    Snooze(Date),
    Reply {
        reply: String,
        proposal: Option<String>,
        text_version: i64,
        card_version: i64,
    },
}

impl Act {
    pub(in crate::actions) fn name(self) -> &'static str {
        match self {
            Self::Request => "request_attention",
            Self::Update => "update_attention",
            Self::Withdraw => "withdraw_attention",
            Self::Process => "process_attention",
            Self::Snooze => "snooze_attention",
            Self::Reply => "reply_attention",
        }
    }

    pub(in crate::actions) fn destructive(self) -> bool {
        !matches!(self, Self::Request)
    }

    pub(in crate::actions) fn errors(self) -> &'static [&'static str] {
        match self {
            Self::Request => &[
                "invalid_arguments",
                "not_found",
                "read_only",
                "stale_revision",
                "already_requested",
            ],
            Self::Update | Self::Withdraw => &[
                "invalid_arguments",
                "not_found",
                "read_only",
                "stale_revision",
                "not_requested",
            ],
            Self::Process | Self::Snooze => &["invalid_arguments", "not_found", "stale_revision", "not_requested"],
            Self::Reply => &[
                "invalid_arguments",
                "not_found",
                "read_only",
                "stale_revision",
                "not_requested",
                "stale_version",
            ],
        }
    }

    pub(in crate::actions) fn input(self) -> Value {
        let message = json!({"type":"string","minLength":1,"maxLength":MESSAGE});
        let link = json!({"type":"string","format":"uri","maxLength":LINK_BYTES,
            "description":"An HTTP or HTTPS conversation link without a username or password. It grants no access."});
        let proposal = json!({"type":"string","minLength":1,"maxLength":PROPOSAL,
            "description":"The exact action and content put to the recipient for a decision."});
        let or_null = |schema: &Value| {
            let mut schema = schema.clone();
            schema["type"] = json!(["string", "null"]);
            schema
        };
        let mut properties = json!({
            "number":{"type":"integer","minimum":1},
            "revision":{"type":"integer","minimum":1,"description":"The latest revision for this note and recipient that you read."}
        });
        let recipient = json!({"type":"integer","minimum":1,"description":"Member ID of one person or agent who can read the note."});
        if matches!(self, Self::Request | Self::Update) {
            properties["message"] = or_null(&message);
            properties["conversation_url"] = or_null(&link);
            properties["proposal"] = or_null(&proposal);
        }
        let required: &[&str] = match self {
            Self::Request => {
                properties["revision"]["minimum"] = json!(0);
                properties["revision"]["description"] =
                    json!("The latest revision for this note and recipient that you read. Omit it when there is none.");
                properties["recipient"] = recipient;
                &["number", "recipient"]
            }
            Self::Update | Self::Withdraw => {
                properties["recipient"] = recipient;
                &["number", "recipient", "revision"]
            }
            Self::Process => &["number", "revision"],
            Self::Snooze => {
                properties["until"] = json!({"type":"string","format":"date","description":"First UTC day the request shows again, today or later."});
                &["number", "revision", "until"]
            }
            Self::Reply => {
                properties["reply"] = json!({"type":"string","minLength":1,"maxLength":REPLY});
                properties["proposal"] = or_null(&proposal);
                properties["proposal"]["description"] = json!(
                    "The proposal exactly as you read it in this revision. Omit it only when the request has none."
                );
                properties["text_version"] = json!({"type":"integer","minimum":1});
                properties["card_version"] = json!({"type":"integer","minimum":0});
                &["number", "revision", "reply", "text_version", "card_version"]
            }
        };
        let mut schema =
            json!({"type":"object","additionalProperties":false,"properties":properties,"required":required});
        if matches!(self, Self::Update) {
            schema["minProperties"] = json!(4);
        }
        schema
    }

    pub(in crate::actions) fn tool(self) -> Value {
        let (title, description) = match self {
            Self::Request => (
                "Request attention",
                "Ask one reader for input or save a note to your Inbox using your own member ID. Requires write access. Pass number, recipient (member ID) and the latest revision from read_note, even for a closed request. Omit revision only if none exists. You can add a question to an assignment. On already_requested or stale_revision, reread. Use update_attention for an existing explicit request and preserve unanswered questions.",
            ),
            Self::Update => (
                "Update attention",
                "Revise an open explicit request with write access. Pass number, recipient and current revision from read_note plus at least one of message, conversation_url or proposal. Omit fields to keep them or send null to clear them. Preserve everyone's unanswered questions in the new message. Ground never merges messages. Snooze and assignment stay unchanged. On stale_revision, reread and reconcile.",
            ),
            Self::Withdraw => (
                "Withdraw attention",
                "Retract an open explicit request for one recipient with write access. Pass number, recipient and current revision from read_note. The request stays in history. An assignment can keep the note in the recipient's Inbox. On stale_revision, reread before withdrawing.",
            ),
            Self::Process => (
                "Process attention",
                "Clear a request from your own Inbox without replying or changing the assignee. Read access is enough. Pass number and your current revision from read_note. On stale_revision, reread before clearing. Processing does not signal consent.",
            ),
            Self::Snooze => (
                "Snooze attention",
                "Hide your own open request until a date without affecting other recipients or the card's due date. Read access is enough. Pass number, your current revision from read_note and until (YYYY-MM-DD, today or later in UTC). Updates keep that date. On stale_revision, reread before snoozing.",
            ),
            Self::Reply => (
                "Reply to attention",
                "Answer your own open request and clear it with write access. Pass number, reply and your current revision from read_note. Include the exact proposal if present and both text_version and card_version from the current note. On stale_revision or stale_version, read again and confirm the reply still applies to that proposal.",
            ),
        };
        json!({
            "title":title,"description":description,
            "outputSchema":{"type":"object","properties":{
                "spaces":space_ids_schema(),
                "attention":{"type":["object","null"],"required":["number","recipient","revision","active"],"properties":{
                    "number":{"type":"integer"},"recipient":{"type":"integer"},
                    "revision":{"type":"integer"},"active":{"type":"boolean"}
                }}
            }}
        })
    }

    fn plan(self, args: &Value) -> Result<Plan, &'static str> {
        Ok(match self {
            Self::Request => Plan::Request {
                message: words(args, "message", MESSAGE)?.flatten(),
                link: link(args)?.flatten(),
                proposal: words(args, "proposal", PROPOSAL)?.flatten(),
            },
            Self::Update if args.as_object().is_some_and(|fields| fields.len() < 4) => return Err("arguments"),
            Self::Update => Plan::Update {
                message: words(args, "message", MESSAGE)?,
                link: link(args)?,
                proposal: words(args, "proposal", PROPOSAL)?,
            },
            Self::Withdraw => Plan::Withdraw,
            Self::Process => Plan::Process,
            Self::Snooze => Plan::Snooze(
                args["until"]
                    .as_str()
                    .filter(|raw| raw.len() == 10)
                    .and_then(|raw| raw.parse::<Date>().ok())
                    .filter(|day| *day >= laravel::now().date())
                    .ok_or("until")?,
            ),
            Self::Reply => Plan::Reply {
                reply: words(args, "reply", REPLY)?.flatten().ok_or("reply")?,
                proposal: words(args, "proposal", PROPOSAL)?.flatten(),
                text_version: positive_integer(&args["text_version"]).ok_or("text_version")?,
                card_version: non_negative_integer(&args["card_version"]).ok_or("card_version")?,
            },
        })
    }

    pub(in crate::actions) async fn run(
        self,
        note: Note,
        access: NoteAccess,
        args: &Value,
        mut result: Value,
    ) -> laravel::Result<Value> {
        let number = note.number;
        let recipient = match self {
            Self::Process | Self::Snooze | Self::Reply => access.author(),
            _ => match positive_integer(&args["recipient"]) {
                Some(id) => id,
                None => return Ok(invalid(result, "recipient")),
            },
        };
        let Some(stamp) = access.attention_stamp(self, recipient) else {
            return Ok(failure(result, "read_only", "number"));
        };
        let seen = match (self, args.get("revision")) {
            (Self::Request, None) => Some(0),
            (Self::Request, Some(value)) => non_negative_integer(value),
            (_, Some(value)) => positive_integer(value),
            (_, None) => None,
        };
        let Some(seen) = seen else {
            return Ok(invalid(result, "revision"));
        };
        let plan = match self.plan(args) {
            Ok(plan) => plan,
            Err(field) => return Ok(invalid(result, field)),
        };
        if matches!(self, Self::Request | Self::Update) && !access.reached().can_read(recipient, true).await? {
            return Ok(invalid(result, "recipient"));
        }
        let latest = AttentionRevision::latest(note.id, recipient).await?;
        let previous = latest.as_ref().map_or(0, |r| r.revision);
        if i64::from(previous) != seen {
            return Ok(failure(result, "stale_revision", "revision"));
        }
        let base = Change {
            recipient_id: recipient,
            previous,
            ..Change::default()
        };
        let change = match plan.apply(latest.filter(|r| r.active), &note, base, recipient == stamp.author) {
            Ok(change) => change,
            Err(Refused::Text) => return stale_text(result, &note).await,
            Err(Refused::Card) => return stale_card(result, &note).await,
            Err(Refused::Failure(code, field)) => return Ok(failure(result, code, field)),
        };
        let saved = change
            .record(&note, (stamp.author, &stamp.client, stamp.credential, stamp.at))
            .await?;
        result["attention"] =
            json!({"number":number,"recipient":recipient,"revision":saved.revision,"active":saved.active});
        Ok(result)
    }
}

enum Refused {
    Text,
    Card,
    Failure(&'static str, &'static str),
}

impl Plan {
    fn apply(self, open: Option<AttentionRevision>, note: &Note, base: Change, own: bool) -> Result<Change, Refused> {
        let closed = |field| Refused::Failure("not_requested", field);
        Ok(match self {
            Plan::Request {
                message,
                link,
                proposal,
            } => {
                if open.as_ref().is_some_and(|r| r.explicit) {
                    return Err(Refused::Failure("already_requested", "recipient"));
                }
                Change {
                    action: if own { "saved" } else { "requested" },
                    assigned: open.as_ref().is_some_and(|r| r.assigned),
                    explicit: true,
                    message,
                    conversation_url: link,
                    proposal,
                    snoozed_until: open.and_then(|r| r.snoozed_until),
                    ..base
                }
            }
            Plan::Update {
                message,
                link,
                proposal,
            } => {
                let open = open.filter(|r| r.explicit).ok_or(closed("recipient"))?;
                Change {
                    action: "updated",
                    assigned: open.assigned,
                    explicit: true,
                    message: message.unwrap_or(open.message),
                    conversation_url: link.unwrap_or(open.conversation_url),
                    proposal: proposal.unwrap_or(open.proposal),
                    snoozed_until: open.snoozed_until,
                    ..base
                }
            }
            Plan::Withdraw => {
                let open = open.filter(|r| r.explicit).ok_or(closed("recipient"))?;
                Change {
                    action: "withdrawn",
                    assigned: open.assigned,
                    snoozed_until: open.snoozed_until.filter(|_| open.assigned),
                    ..base
                }
            }
            Plan::Process => {
                open.ok_or(closed("number"))?;
                Change {
                    action: "processed",
                    ..base
                }
            }
            Plan::Snooze(until) => {
                let open = open.ok_or(closed("number"))?;
                Change {
                    action: "snoozed",
                    assigned: open.assigned,
                    explicit: open.explicit,
                    message: open.message,
                    conversation_url: open.conversation_url,
                    proposal: open.proposal,
                    snoozed_until: Some(until),
                    ..base
                }
            }
            Plan::Reply {
                reply,
                proposal,
                text_version,
                card_version,
            } => {
                let open = open.ok_or(closed("number"))?;
                if open.proposal != proposal {
                    return Err(Refused::Failure("stale_revision", "proposal"));
                }
                if text_version != i64::from(note.text_version) {
                    return Err(Refused::Text);
                }
                if card_version != i64::from(note.card_version) {
                    return Err(Refused::Card);
                }
                Change {
                    action: "replied",
                    reply: Some(reply),
                    ..base
                }
            }
        })
    }
}

fn words(args: &Value, field: &'static str, limit: usize) -> Result<Option<Option<String>>, &'static str> {
    match args.get(field) {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(Value::String(text))
            if !text.trim().is_empty() && text.chars().count() <= limit && !text.contains('\0') =>
        {
            Ok(Some(Some(text.clone())))
        }
        Some(_) => Err(field),
    }
}

fn link(args: &Value) -> Result<Option<Option<String>>, &'static str> {
    let field = "conversation_url";
    let given = words(args, field, LINK_BYTES)?;
    let Some(Some(raw)) = given else {
        return Ok(given);
    };
    let url = url::Url::parse(&raw).map_err(|_| field)?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.as_str().len() > LINK_BYTES
    {
        return Err(field);
    }
    Ok(Some(Some(url.into())))
}
