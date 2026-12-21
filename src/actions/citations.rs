use std::collections::HashMap;

use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::stream::TryStreamExt;
use serde::Serialize;

use crate::access::{Operation, Permit, Rule};
use crate::actions::search::{fold, tsquery};
use crate::models::{Note, cited_in};

const MOST_FOUND: usize = 20;
const MOST_RECENT: u64 = 8;

#[derive(Serialize)]
pub struct Citation {
    pub number: i64,
    pub title: Option<String>,
}

#[derive(db::FromRow, Serialize)]
pub struct Citable {
    pub number: i64,
    pub title: String,
    pub space: Uuid,
    pub space_name: String,
}

pub async fn record(note: &Note) -> laravel::Result<()> {
    db::table("note_citations")
        .filter(col("note_id").eq(note.id))
        .delete()
        .await?;
    let numbers = cited_in(&note.body);
    if numbers.is_empty() {
        return Ok(());
    }

    db::table("note_citations")
        .insert(
            numbers
                .into_iter()
                .map(|number| db::values! { note_id: note.id, number: number })
                .collect::<Vec<_>>(),
        )
        .await?;

    Ok(())
}

pub async fn resolve(readable: db::Builder, body: &str) -> laravel::Result<Vec<Citation>> {
    Ok(targets(readable, body)
        .await?
        .into_iter()
        .map(|(number, target)| Citation {
            number,
            title: target.map(|note| note.title),
        })
        .collect())
}

pub(super) async fn targets(readable: db::Builder, body: &str) -> laravel::Result<Vec<(i64, Option<Citable>)>> {
    let numbers = cited_in(body);
    if numbers.is_empty() {
        return Ok(Vec::new());
    }
    let mut targets: HashMap<_, _> = citable(readable)
        .filter(col("note.number").is_in(&numbers))
        .get::<Citable>()
        .await?
        .into_iter()
        .map(|note| (note.number, note))
        .collect();
    Ok(numbers
        .into_iter()
        .map(|number| (number, targets.remove(&number)))
        .collect())
}

fn citable(readable: db::Builder) -> db::Builder {
    db::table("notes as note")
        .join("spaces as space", col("space.id").eq(col("note.space_id")))
        .filter(col("note.space_id").is_in(readable) & col("note.trashed_at").is_null())
        .order_by(col("note.text_at").desc())
        .order_by(col("note.number").desc())
        .select([
            "note.number",
            "note.title",
            "space.id as space",
            "space.name as space_name",
        ])
}

pub async fn citers(readable: db::Builder, number: i64) -> laravel::Result<Vec<Citable>> {
    citable(readable)
        .join("note_citations as citation", col("note.id").eq(col("citation.note_id")))
        .filter(col("citation.number").eq(number) & col("note.number").ne(number))
        .get()
        .await
}

pub struct FindCitable {
    pub query: String,
}

impl Operation for FindCitable {
    type Output = Vec<Citable>;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Vec<Citable>> {
        let notes = citable(permit.readable_spaces());
        let typed = fold(self.query.trim());
        if typed.is_empty() {
            return notes.limit(MOST_RECENT).get().await;
        }

        let parts = words(&typed);
        let Some(first) = parts.first() else {
            return Ok(Vec::new());
        };
        let numeric = typed.bytes().all(|b| b.is_ascii_digit());
        let notes = if numeric {
            let prefix = format!("{typed}%");
            notes.filter(db::raw!("note.number::text LIKE {prefix}::text"))
        } else {
            let query = tsquery(&parts);
            notes.filter(db::raw!(
                "(note.search_vector IS NULL OR note.search_vector @@ {query}::tsquery)"
            ))
        };
        let mut preferred = Vec::new();
        let mut others = Vec::new();
        let mut rows = notes.cursor::<Citable>();
        while let Some(note) = rows.try_next().await? {
            let priority = if numeric {
                let digits = note.number.to_string();
                if !digits.starts_with(&typed) {
                    continue;
                }
                digits == typed
            } else {
                let title = fold(&note.title);
                let in_title = words(&title);
                if !parts
                    .iter()
                    .all(|part| in_title.iter().any(|word| word.starts_with(part)))
                {
                    continue;
                }
                in_title.first().is_some_and(|word| word.starts_with(first))
            };
            if priority {
                preferred.push(note);
                if preferred.len() == MOST_FOUND {
                    break;
                }
            } else if others.len() < MOST_FOUND {
                others.push(note);
            }
        }
        preferred.extend(others.into_iter().take(MOST_FOUND - preferred.len()));
        Ok(preferred)
    }
}

fn words(text: &str) -> Vec<&str> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect()
}
