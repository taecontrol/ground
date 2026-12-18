use std::collections::HashMap;

use laravel::db::{self, col};
use laravel::str::Uuid;
use serde::Serialize;

use crate::access::{Operation, Permit, Rule};
use crate::models::{Note, cited_in};

const MOST_FOUND: usize = 20;
const MOST_RECENT: u64 = 8;

#[derive(Serialize)]
pub struct Citation {
    pub number: i64,
    pub title: Option<String>,
}

#[derive(Serialize)]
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
    let numbers = cited_in(body);
    if numbers.is_empty() {
        return Ok(Vec::new());
    }
    let titles: HashMap<i64, String> = db::table("notes")
        .filter(col("number").is_in(&numbers) & col("space_id").is_in(readable) & col("trashed_at").is_null())
        .select(["number", "title"])
        .get::<(i64, String)>()
        .await?
        .into_iter()
        .collect();

    Ok(numbers
        .into_iter()
        .map(|number| Citation {
            number,
            title: titles.get(&number).cloned(),
        })
        .collect())
}

pub async fn citers(readable: db::Builder, number: i64) -> laravel::Result<Vec<Citable>> {
    let rows: Vec<(i64, String, Uuid, String)> = db::table("note_citations as citation")
        .join("notes as note", col("note.id").eq(col("citation.note_id")))
        .join("spaces as space", col("space.id").eq(col("note.space_id")))
        .filter(
            col("citation.number").eq(number)
                & col("note.number").ne(number)
                & col("note.space_id").is_in(readable)
                & col("note.trashed_at").is_null(),
        )
        .order_by(col("note.text_at").desc())
        .order_by(col("note.number").desc())
        .select(["note.number", "note.title", "space.id", "space.name"])
        .get()
        .await?;

    Ok(rows
        .into_iter()
        .map(|(number, title, space, space_name)| Citable {
            number,
            title,
            space,
            space_name,
        })
        .collect())
}

pub struct FindCitable {
    pub query: String,
}

impl Operation for FindCitable {
    type Output = Vec<Citable>;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Vec<Citable>> {
        let readable = db::table("notes as note")
            .join("spaces as space", col("space.id").eq(col("note.space_id")))
            .filter(col("note.space_id").is_in(permit.readable_spaces()) & col("note.trashed_at").is_null())
            .order_by(col("note.text_at").desc())
            .order_by(col("note.number").desc())
            .select(["note.number", "note.title", "space.id", "space.name"]);
        let typed = fold(self.query.trim());

        let rows: Vec<(i64, String, Uuid, String)> = if typed.is_empty() {
            readable.limit(MOST_RECENT).get().await?
        } else {
            readable.get().await?
        };
        let mut found: Vec<(u8, Citable)> = rows
            .into_iter()
            .filter_map(|(number, title, space, space_name)| {
                let rank = rank(&typed, number, &title)?;
                Some((
                    rank,
                    Citable {
                        number,
                        title,
                        space,
                        space_name,
                    },
                ))
            })
            .collect();
        found.sort_by_key(|(rank, _)| *rank);

        Ok(found.into_iter().take(MOST_FOUND).map(|(_, citable)| citable).collect())
    }
}

fn rank(typed: &str, number: i64, title: &str) -> Option<u8> {
    if typed.is_empty() {
        return Some(0);
    }
    if typed.chars().all(|c| c.is_ascii_digit()) {
        let digits = number.to_string();
        return if digits == typed {
            Some(0)
        } else {
            digits.starts_with(typed).then_some(1)
        };
    }
    let title = fold(title);
    let in_title = words(&title);
    let parts = words(typed);
    let first = parts.first()?;
    if !parts
        .iter()
        .all(|part| in_title.iter().any(|word| word.starts_with(part)))
    {
        return None;
    }

    Some(if in_title.first().is_some_and(|word| word.starts_with(first)) {
        0
    } else {
        1
    })
}

fn words(text: &str) -> Vec<&str> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect()
}

fn fold(text: &str) -> String {
    text.chars()
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' | 'ã' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            'ç' => 'c',
            other => other,
        })
        .collect()
}
