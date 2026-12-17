use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};

const MOST_DIGITS: usize = 15;

pub fn cited_in(body: &str) -> Vec<i64> {
    let mut prose = String::new();
    let mut hidden = 0usize;

    for event in Parser::new_ext(
        body,
        Options::ENABLE_TABLES | Options::ENABLE_TASKLISTS | Options::ENABLE_STRIKETHROUGH,
    ) {
        match event {
            Event::Start(Tag::CodeBlock(_) | Tag::Link { .. } | Tag::Image { .. }) => {
                hidden += 1;
                prose.push('\n');
            }
            Event::End(TagEnd::CodeBlock | TagEnd::Link | TagEnd::Image) => {
                hidden -= 1;
                prose.push('\n');
            }
            Event::Text(text) if hidden == 0 => prose.push_str(&text),
            Event::Start(Tag::Emphasis | Tag::Strong | Tag::Strikethrough)
            | Event::End(TagEnd::Emphasis | TagEnd::Strong | TagEnd::Strikethrough)
            | Event::Text(_) => {}
            _ => prose.push('\n'),
        }
    }

    let mut numbers = citations(&prose);
    numbers.sort_unstable();
    numbers.dedup();
    numbers
}

fn citations(prose: &str) -> Vec<i64> {
    let chars: Vec<char> = prose.chars().collect();
    let joins = |at: usize| chars.get(at).is_some_and(|c| c.is_alphanumeric() || *c == '_');
    let mut numbers = Vec::new();

    for (at, c) in chars.iter().enumerate() {
        if *c != '#' || (at > 0 && (joins(at - 1) || matches!(chars[at - 1], '#' | '&' | '/'))) {
            continue;
        }
        let digits: String = chars[at + 1..].iter().take_while(|c| c.is_ascii_digit()).collect();
        if digits.is_empty() || digits.len() > MOST_DIGITS || digits.starts_with('0') || joins(at + 1 + digits.len()) {
            continue;
        }
        numbers.push(digits.parse().expect("at most fifteen digits fit in an i64"));
    }

    numbers
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hash_and_a_number_cite_a_note_wherever_prose_allows_it() {
        assert_eq!(cited_in("See #142, then (#7) and #12."), vec![7, 12, 142]);
        assert_eq!(cited_in("#3 opens the line\n\n- an item cites #4"), vec![3, 4]);
        assert_eq!(cited_in("PR #47 shipped"), vec![47]);
        assert_eq!(cited_in("**#5** and _#6_"), vec![5, 6]);
        assert_eq!(cited_in("| a | b |\n|---|---|\n| #8 | x |"), vec![8]);
        assert_eq!(cited_in("#9 and #9 again"), vec![9]);
    }

    #[test]
    fn code_links_words_and_odd_numbers_are_not_citations() {
        assert_eq!(cited_in("Use `#12` in code"), Vec::<i64>::new());
        assert_eq!(cited_in("```\n#13\n```"), Vec::<i64>::new());
        assert_eq!(cited_in("[see #14](https://example.com)"), Vec::<i64>::new());
        assert_eq!(cited_in("repo#15 a#16 ##17 #18b #0 #019 &#20"), Vec::<i64>::new());
        assert_eq!(cited_in("# Heading"), Vec::<i64>::new());
        assert_eq!(cited_in("#1234567890123456"), Vec::<i64>::new());
    }
}
