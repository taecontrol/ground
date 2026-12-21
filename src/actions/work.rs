use std::collections::HashMap;

use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{Operation, Permit, Rule};
use crate::actions::{
    notes::{self, cards::Assignee},
    spaces::Listed,
};
use crate::models::Space;

pub struct ListWork;

pub struct OpenWork;

#[derive(Serialize)]
pub struct Work {
    person: i64,
    spaces: Vec<Listed>,
    rows: Vec<Row>,
}

#[derive(Serialize)]
struct Row {
    number: i64,
    space: Uuid,
    title: String,
    en: String,
    es: String,
    category: &'static str,
    assignee: Assignee,
    own_agent: bool,
    by: Assignee,
    assigned: Timestamp,
    changed: Timestamp,
}

#[derive(db::FromRow)]
struct Card {
    number: i64,
    space: Uuid,
    title: String,
    state: i32,
    assignee: i64,
    owner: Option<i64>,
    assigned_by: i64,
    assigned: Timestamp,
    changed: Timestamp,
}

impl Operation for ListWork {
    type Output = Work;
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Work> {
        list_work(&permit).await
    }
}

impl Operation for OpenWork {
    type Output = (bool, Work);
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<(bool, Work)> {
        let is_admin = permit.actor().is_admin;
        let work = list_work(&permit).await?;
        Ok((is_admin, work))
    }
}

async fn list_work<O>(permit: &Permit<O>) -> laravel::Result<Work> {
    let person = permit.actor().member_id;
    let spaces = Space::query()
        .filter(Space::id.is_in(permit.readable_spaces()))
        .order_by(Space::id.asc())
        .shared_lock()
        .get()
        .await?;
    let mut unfinished_by_space = Vec::new();
    let mut columns = HashMap::new();
    for space in &spaces {
        let mut states = Vec::new();
        for state in &space.states.0 {
            if state.category() != "finished" {
                states.push(state.id);
                columns.insert((space.id, state.id), state);
            }
        }
        if !states.is_empty() {
            unfinished_by_space.push((space.id, states));
        }
    }
    let rows = if unfinished_by_space.is_empty() {
        Vec::new()
    } else {
        let cards = cards(permit, &unfinished_by_space)
            .await?
            .into_iter()
            .filter_map(|card| columns.get(&(card.space, card.state)).map(|state| (card, *state)))
            .collect::<Vec<_>>();
        let members = notes::members(cards.iter().flat_map(|(card, _)| [card.assignee, card.assigned_by])).await?;
        cards
            .into_iter()
            .map(|(card, state)| Row {
                number: card.number,
                space: card.space,
                title: card.title,
                en: state.en.clone(),
                es: state.es.clone(),
                category: state.category(),
                assignee: Assignee::from(members[&card.assignee].clone()),
                own_agent: card.owner == Some(person),
                by: Assignee::from(members[&card.assigned_by].clone()),
                assigned: card.assigned,
                changed: card.changed,
            })
            .collect()
    };
    Ok(Work {
        person,
        spaces: spaces.iter().map(Listed::of).collect(),
        rows,
    })
}

fn unfinished_filter(space_col: &str, state_col: &str, by_space: &[(Uuid, Vec<i32>)]) -> db::Condition {
    let mut iter = by_space.iter();
    let (first_space, first_states) = iter.next().expect("non-empty unfinished spaces");
    let mut condition = col(space_col).eq(*first_space) & col(state_col).is_in(first_states.clone());
    for (space_id, states) in iter {
        condition |= col(space_col).eq(*space_id) & col(state_col).is_in(states.clone());
    }
    condition
}

async fn cards<O>(permit: &Permit<O>, by_space: &[(Uuid, Vec<i32>)]) -> laravel::Result<Vec<Card>> {
    let history = db::table("note_changes as c")
        .join("notes as card", col("card.id").eq(col("c.note_id")))
        .filter(col("card.trashed_at").is_null() & unfinished_filter("card.space_id", "card.state", by_space))
        .filter(db::raw!("c.kind not in ('attention_changed', 'replied')"))
        .select(["c.note_id"])
        .add_select([
            db::raw!("max(c.position) filter (where c.kind in ('created', 'card_created', 'assignee_changed'))")
                .alias("assignment"),
            db::raw!("max(c.at)").alias("changed"),
        ])
        .group_by(["c.note_id"]);

    db::table("notes as n")
        .filter(col("n.space_id").is_in(permit.readable_spaces()))
        .filter(col("n.trashed_at").is_null() & unfinished_filter("n.space_id", "n.state", by_space))
        .join(db::sub(history, "h"), col("h.note_id").eq(col("n.id")))
        .join("note_changes as a", col("a.position").eq(col("h.assignment")))
        .left_join("agents as agent", col("agent.member_id").eq(col("n.assignee")))
        .select([
            "n.number",
            "n.title",
            "n.space_id as space",
            "n.state",
            "n.assignee",
            "agent.owner_id as owner",
            "a.author as assigned_by",
            "a.at as assigned",
            "h.changed",
        ])
        .order_by(col("n.number").desc())
        .get()
        .await
}
