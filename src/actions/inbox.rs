use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::time::{Timestamp, civil::Date, today};
use serde::Serialize;
use std::collections::BTreeMap;

use crate::access::{NoteOperation, NotePermit, Operation, Permit, Refusal, Rule, SpaceRule};
use crate::actions::{
    attention::Change,
    citations, list_inbox,
    notes::{
        self,
        cards::{Assignee, Card},
    },
};
use crate::models::{AttentionRevision, Note, Space, State};

pub struct OpenInbox {
    pub number: Option<i64>,
    pub later: bool,
}

#[derive(Serialize)]
pub struct Inbox {
    person: i64,
    today: Date,
    rows: Vec<Request>,
    snoozed: Vec<Request>,
    note: Option<Reading>,
}

#[derive(db::FromRow)]
struct Pending {
    number: i64,
    space: Uuid,
    title: String,
    state: Option<i32>,
    due: Option<Date>,
    until: Option<Date>,
    since: Timestamp,
    revision: i32,
    assigned: bool,
    explicit: bool,
    message: Option<String>,
    proposal: Option<String>,
    conversation_url: Option<String>,
    sender: i64,
}

#[derive(Serialize)]
struct Request {
    number: i64,
    space: String,
    title: String,
    due: Option<Date>,
    until: Option<Date>,
    revision: i32,
    assigned: bool,
    explicit: bool,
    sender: Assignee,
    message: Option<String>,
    proposal: Option<String>,
    conversation_url: Option<String>,
}

#[derive(Serialize)]
struct Reading {
    number: i64,
    origin: notes::Writer,
    body: String,
    citations: Vec<citations::Citation>,
    state: Option<State>,
    card: Card,
}

impl Operation for OpenInbox {
    type Output = Inbox;
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Inbox> {
        let person = permit.actor().member_id;
        let day = today();
        let spaces = Space::query()
            .filter(Space::id.is_in(permit.readable_spaces()))
            .order_by(Space::id.asc())
            .shared_lock()
            .get()
            .await?
            .into_iter()
            .map(|s| (s.id, s))
            .collect::<BTreeMap<_, _>>();
        let mut pending = list_inbox::current(person, spaces.keys().copied().collect())
            .filter(col("n.space_id").is_in(permit.readable_spaces()))
            .add_select([
                "ar.snoozed_until as until",
                "ar.message",
                "ar.proposal",
                "ar.conversation_url",
            ])
            .add_select([db::raw!(
                "(select source.author_id from attention_revisions as source
                where source.note_id = ar.note_id and source.recipient_id = ar.recipient_id
                and source.revision <= ar.revision
                and not exists (select 1 from attention_revisions as closed
                    where closed.note_id = ar.note_id and closed.recipient_id = ar.recipient_id
                    and closed.revision > source.revision and not closed.active)
                and ((ar.explicit and source.action in ('requested','saved','updated'))
                  or (not ar.explicit and source.action = 'assigned'))
                order by source.revision desc limit 1)"
            )
            .alias("sender")])
            .get::<Pending>()
            .await?;
        for row in &mut pending {
            row.until = row.until.filter(|date| *date > day);
        }
        let state = |row: &Pending| spaces[&row.space].states.0.iter().find(|s| Some(s.id) == row.state);
        pending.sort_by_cached_key(|row| {
            (
                row.until,
                list_inbox::priority(
                    day,
                    row.due,
                    state(row).is_some_and(|s| !s.finished),
                    row.since,
                    row.number,
                ),
            )
        });
        let mut visible = pending.iter().filter(|r| self.later || r.until.is_none());
        let selected = visible
            .clone()
            .find(|row| Some(row.number) == self.number)
            .or_else(|| visible.next());
        let note = match selected {
            Some(row) => reading(&permit, row, &spaces[&row.space]).await?,
            None => None,
        };
        let senders = notes::members(pending.iter().map(|r| r.sender)).await?;
        let (rows, snoozed) = pending
            .into_iter()
            .map(|row| Request {
                number: row.number,
                space: spaces[&row.space].name.clone(),
                due: row.due.filter(|_| state(&row).is_some_and(|s| !s.finished)),
                until: row.until,
                title: row.title,
                revision: row.revision,
                assigned: row.assigned,
                explicit: row.explicit,
                sender: Assignee::from(senders[&row.sender].clone()),
                message: row.message,
                proposal: row.proposal,
                conversation_url: row.conversation_url,
            })
            .partition(|r| r.until.is_none());
        Ok(Inbox {
            person,
            today: day,
            rows,
            snoozed,
            note,
        })
    }
}

async fn reading(permit: &Permit<OpenInbox>, row: &Pending, space: &Space) -> laravel::Result<Option<Reading>> {
    let Some(note) = Note::query()
        .filter(Note::number.eq(row.number) & Note::space_id.eq(row.space) & Note::trashed_at.is_null())
        .first()
        .await?
    else {
        return Ok(None);
    };
    let members = notes::members([note.created_by].into_iter().chain(note.assignee)).await?;
    Ok(Some(Reading {
        number: note.number,
        origin: notes::writer(&members, note.created_by, &note.created_client),
        citations: citations::resolve(permit.readable_spaces(), &note.body).await?,
        state: space.states.0.iter().find(|s| Some(s.id) == note.state).cloned(),
        card: Card::of(&note, &members),
        body: note.body,
    }))
}

#[derive(Serialize)]
pub struct PersonalRequest {
    person: i64,
    today: Date,
    revision: i32,
    active: bool,
    until: Option<Date>,
}

impl PersonalRequest {
    pub(super) async fn for_note(note: &Note, person: i64) -> laravel::Result<Self> {
        let latest = AttentionRevision::latest(note.id, person).await?;
        let day = today();
        Ok(Self {
            person,
            today: day,
            revision: latest.as_ref().map_or(0, |r| r.revision),
            active: latest.as_ref().is_some_and(|r| r.active),
            until: latest.and_then(|r| r.snoozed_until).filter(|date| *date > day),
        })
    }
}

pub enum Action {
    Save,
    Snooze(Date),
    Process,
}

pub struct ManageRequest {
    pub number: i64,
    pub person: i64,
    pub revision: i32,
    pub action: Action,
}

impl NoteOperation for ManageRequest {
    type Output = ();
    const RULE: SpaceRule = SpaceRule::Read;
    const LOCK_FOR_UPDATE: bool = true;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        if self.person != stamp.author() {
            return Err(Refusal::NotFound.into());
        }
        if matches!(self.action, Action::Save) && !permit.may(SpaceRule::Write) {
            return Err(Refusal::NotOnList.into());
        }
        let note = permit.note();
        let latest = AttentionRevision::latest(note.id, stamp.author()).await?;
        if latest.as_ref().map_or(0, |r| r.revision) != self.revision {
            return Err(laravel::abort(409));
        }
        let base = Change {
            recipient_id: stamp.author(),
            previous: self.revision,
            ..Change::default()
        };
        let change = match (self.action, latest.filter(|r| r.active)) {
            (Action::Save, None) => Change {
                action: "saved",
                explicit: true,
                ..base
            },
            (Action::Process, Some(_)) => Change {
                action: "processed",
                ..base
            },
            (Action::Snooze(until), Some(open)) => {
                if until < today() {
                    return Err(laravel::abort(422));
                }
                base.snooze(open, until)
            }
            _ => return Err(laravel::abort(409)),
        };
        let client = String::from(stamp.client());
        change.record(note, (stamp.author(), &client, None, stamp.at())).await?;
        Ok(())
    }
}
