use laravel::model::model;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use rand::Rng;
use serde::{Deserialize, Serialize};

const REFERENCE_ALPHABET: &[u8] = b"23456789ABCDEFGHJKMNPQRSTUVWXYZ";

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum GrantKind {
    Setup,
    Recovery,
}

#[model]
pub struct EnrolmentGrant {
    pub id: i64,
    pub kind: GrantKind,
    pub person_id: Option<i64>,
    #[serde(skip)]
    pub secret_digest: Vec<u8>,
    pub reference: Option<String>,
    #[serde(skip)]
    pub webauthn_user_handle: Option<Uuid>,
    pub approved_at: Option<Timestamp>,
    pub expires_at: Timestamp,
    pub used_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl EnrolmentGrant {
    pub fn new_reference() -> String {
        let mut rng = rand::rng();
        let mut pick = || REFERENCE_ALPHABET[rng.random_range(0..REFERENCE_ALPHABET.len())] as char;
        let first: String = (0..3).map(|_| pick()).collect();
        let second: String = (0..3).map(|_| pick()).collect();

        format!("{first}-{second}")
    }

    pub fn normalize_reference(reference: &str) -> String {
        let characters: String = reference
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .map(|character| character.to_ascii_uppercase())
            .collect();

        match characters.len() {
            6 => format!("{}-{}", &characters[..3], &characters[3..]),
            _ => characters,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn references_read_the_same_however_the_operator_types_them() {
        assert_eq!(EnrolmentGrant::normalize_reference("k7q-4mx"), "K7Q-4MX");
        assert_eq!(EnrolmentGrant::normalize_reference(" K7Q4MX "), "K7Q-4MX");
        assert_eq!(EnrolmentGrant::normalize_reference("K7Q-4MX-1"), "K7Q4MX1");
    }

    #[test]
    fn references_avoid_characters_that_read_alike() {
        for _ in 0..200 {
            let reference = EnrolmentGrant::new_reference();
            assert_eq!(reference.len(), 7);
            assert!(!reference.contains(['0', 'O', '1', 'I', 'L']));
        }
    }
}
