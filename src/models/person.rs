use laravel::auth::{Authenticatable, UserProvider};
use laravel::container::singleton;
use laravel::hash::PasswordHash;
use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model};
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::models::{Client, Member, MemberKind};

#[model(table = "people")]
pub struct Person {
    #[key]
    pub member_id: i64,
    pub email: String,
    #[serde(skip)]
    pub webauthn_user_handle: Uuid,
    #[default]
    pub is_admin: bool,
    pub removed_at: Option<Timestamp>,
    pub removed_by: Option<i64>,
    pub removed_through: Option<Client>,
    pub sessions_ended_at: Option<Timestamp>,
    #[serde(skip)]
    pub kept_session: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to(foreign_key = "member_id")]
    pub member: BelongsTo<Member>,
}

impl Person {
    pub async fn active(id: i64) -> laravel::Result<Option<Person>> {
        Person::query()
            .with(Person::member)
            .filter(Person::member_id.eq(id) & Person::removed_at.is_null())
            .first()
            .await
    }

    pub fn name(&self) -> &str {
        &self.member.name
    }
}

impl Authenticatable for Person {
    type Id = i64;

    fn auth_id(&self) -> i64 {
        self.member_id
    }

    fn auth_password(&self) -> Option<&PasswordHash> {
        None
    }

    fn remember_token(&self) -> Option<&str> {
        None
    }
}

pub struct People;

#[singleton]
async fn people() -> laravel::Result<People> {
    Ok(People)
}

impl UserProvider for People {
    type User = Person;

    async fn find(&self, id: &i64) -> laravel::Result<Option<Person>> {
        Person::active(*id).await
    }

    async fn find_for_login(&self, _login: &str) -> laravel::Result<Option<Person>> {
        Ok(None)
    }

    async fn update_password(&self, _person: &Person, _password: &PasswordHash) -> laravel::Result<()> {
        Err(laravel::Error::msg("people sign in with passkeys and have no password"))
    }

    async fn update_remember_token(&self, _person: &Person, _token: &str) -> laravel::Result<()> {
        Ok(())
    }
}

#[factory(Person)]
pub struct PersonFactory;

impl PersonFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Person> {
        create!(Person {
            member: Member {
                kind: MemberKind::Person,
                name: fake.name(),
            },
            email: fake.unique().email(),
            webauthn_user_handle: Uuid::new_v4(),
        })
    }

    pub fn admin(self) -> Self {
        self.state(|person, _| person.is_admin(true))
    }
}
