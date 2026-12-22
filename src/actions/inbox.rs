use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::time::{Timestamp, civil::Date, today};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

use crate::access::{NoteOperation, NotePermit, Operation, Permit, Refusal, Rule, SpaceRule};
use crate::actions::{
    attention::{Answer, Change},
    citations, list_inbox,
    notes::{
        self,
        cards::{self, Assignee, Card},
    },
};
use crate::models::{AttentionRevision, Member, Note, Person, Space, State};

pub struct OpenInbox {
    pub number: Option<i64>,
    pub later: bool,
}

pub struct OpenHome;

pub struct CountWaiting;

pub struct Home {
    pub is_admin: bool,
    pub alone: bool,
    pub inbox: Inbox,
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
    text_version: i32,
    card_version: i32,
    revision: i32,
    start_revision: Option<i32>,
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
    start_revision: Option<i32>,
    assigned: bool,
    explicit: bool,
    sender: Assignee,
    message: Option<String>,
    proposal: Option<String>,
    conversation_url: Option<String>,
}

#[derive(Serialize)]
struct Reading {
    space: Uuid,
    title: String,
    at: Timestamp,
    by: notes::Writer,
    states: Vec<State>,
    assignees: Vec<Assignee>,
    number: i64,
    origin: notes::Writer,
    can_write: bool,
    text_version: i32,
    tags: Vec<String>,
    body: String,
    citations: Vec<citations::Citation>,
    state: Option<State>,
    card: Card,
}

fn pending(person: i64, spaces: Vec<Uuid>) -> db::Builder {
    list_inbox::current(person, spaces)
        .add_select([
            "ar.snoozed_until as until",
            "n.text_version",
            "n.card_version",
            "ar.message",
            "ar.proposal",
            "ar.conversation_url",
        ])
        .add_select([db::raw!(
            "(select max(question.revision) from attention_revisions as question
                where ar.explicit and question.note_id = ar.note_id and question.recipient_id = ar.recipient_id
                and question.action in ('requested','saved'))"
        )
        .alias("start_revision")])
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
}

impl Request {
    fn new(row: Pending, space: &Space, sender: Assignee) -> Self {
        Self {
            number: row.number,
            space: space.name.clone(),
            due: row.due.filter(|_| {
                space
                    .states
                    .0
                    .iter()
                    .any(|s| Some(s.id) == row.state && !s.is_finished())
            }),
            until: row.until,
            title: row.title,
            revision: row.revision,
            start_revision: row.start_revision,
            assigned: row.assigned,
            explicit: row.explicit,
            sender,
            message: row.message,
            proposal: row.proposal,
            conversation_url: row.conversation_url,
        }
    }
}

impl Operation for OpenInbox {
    type Output = Inbox;
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Inbox> {
        open_inbox(&permit, self.number, self.later).await
    }
}

pub(super) fn waiting<O>(permit: &Permit<O>) -> db::Builder {
    list_inbox::open(permit.actor().member_id)
        .filter(col("n.space_id").is_in(permit.readable_spaces()))
        .filter(col("ar.snoozed_until").is_null() | col("ar.snoozed_until").le(today()))
}

impl Operation for CountWaiting {
    type Output = u64;
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<u64> {
        waiting(&permit).count().await
    }
}

impl Operation for OpenHome {
    type Output = Home;
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Home> {
        let is_admin = permit.actor().is_admin;
        let people: i64 = db::table("people")
            .filter(Person::removed_at.is_null())
            .select([col("*").count()])
            .sole()
            .await?;
        let inbox = open_inbox(&permit, None, false).await?;
        Ok(Home {
            is_admin,
            alone: people == 1,
            inbox,
        })
    }
}

async fn open_inbox<O>(permit: &Permit<O>, number: Option<i64>, later: bool) -> laravel::Result<Inbox> {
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
    if spaces.is_empty() {
        return Ok(Inbox {
            person,
            today: day,
            rows: Vec::new(),
            snoozed: Vec::new(),
            note: None,
        });
    }
    let mut pending = pending(person, spaces.keys().copied().collect())
        .filter(col("n.space_id").is_in(permit.readable_spaces()))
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
                state(row).is_some_and(|s| !s.is_finished()),
                row.since,
                row.number,
            ),
        )
    });
    let mut visible = pending.iter().filter(|r| later || r.until.is_none());
    let selected = visible
        .clone()
        .find(|row| Some(row.number) == number)
        .or_else(|| visible.next());
    let mut known = HashMap::new();
    let note = match selected {
        Some(row) => reading(permit, row, &spaces[&row.space], &mut known).await?,
        None => None,
    };
    notes::fill_members(&mut known, pending.iter().map(|r| r.sender)).await?;
    let (rows, snoozed) = pending
        .into_iter()
        .map(|row| {
            let sender = Assignee::from(known[&row.sender].clone());
            let space = &spaces[&row.space];
            Request::new(row, space, sender)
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

async fn reading<O>(
    permit: &Permit<O>,
    row: &Pending,
    space: &Space,
    known: &mut HashMap<i64, Member>,
) -> laravel::Result<Option<Reading>> {
    let Some(note) = Note::query()
        .filter(
            Note::text_version.eq(row.text_version)
                & Note::card_version.eq(row.card_version)
                & Note::number.eq(row.number)
                & Note::space_id.eq(row.space)
                & Note::trashed_at.is_null(),
        )
        .first()
        .await?
    else {
        return Ok(None);
    };
    let editing = permit.writable_space(space).await?;
    let assignees = match &editing {
        Some(reached) if note.state.is_some() => {
            let readers = reached.readers().await?;
            let assignees = cards::assignees_from(&readers);
            for member in readers {
                known.insert(member.id, member);
            }
            assignees
        }
        _ => vec![],
    };
    notes::fill_members(known, [note.created_by, note.text_by].into_iter().chain(note.assignee)).await?;
    Ok(Some(Reading {
        number: note.number,
        can_write: editing.is_some(),
        space: space.id,
        at: note.text_at,
        by: notes::writer(known, note.text_by, &note.text_client),
        states: space.states.0.clone(),
        assignees,
        text_version: note.text_version,
        origin: notes::writer(known, note.created_by, &note.created_client),
        citations: citations::resolve(permit.readable_spaces(), &note.body).await?,
        state: space.states.0.iter().find(|s| Some(s.id) == note.state).cloned(),
        card: Card::of(&note, known),
        title: note.title,
        tags: note.tags.0,
        body: note.body,
    }))
}

#[derive(Serialize)]
pub struct PersonalRequest {
    request: Option<Request>,
    person: i64,
    today: Date,
    revision: i32,
    active: bool,
    until: Option<Date>,
}

impl PersonalRequest {
    pub(super) async fn for_note(
        note: &Note,
        space: &Space,
        person: i64,
        known: &mut std::collections::HashMap<i64, crate::models::Member>,
    ) -> laravel::Result<Self> {
        let latest = AttentionRevision::latest(note.id, person).await?;
        let request = if latest.as_ref().is_some_and(|r| r.active) {
            let row = pending(person, vec![space.id])
                .filter(col("n.id").eq(note.id))
                .first::<Pending>()
                .await?
                .ok_or(Refusal::NotFound)?;
            notes::fill_members(known, [row.sender]).await?;
            let sender = Assignee::from(known[&row.sender].clone());
            Some(Request::new(row, space, sender))
        } else {
            None
        };
        let day = today();
        Ok(Self {
            person,
            request,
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
    Reply(Answer),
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
        if matches!(self.action, Action::Save | Action::Reply(_)) && !permit.may(SpaceRule::Write) {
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
            (Action::Reply(answer), Some(open)) => answer.apply(note, open, base).map_err(|_| laravel::abort(409))?,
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
