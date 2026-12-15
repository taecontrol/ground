use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct Community {
    pub id: i16,
    pub name: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Community {
    pub async fn current() -> laravel::Result<Option<Community>> {
        Community::query().first().await
    }

    pub async fn exists() -> laravel::Result<bool> {
        Ok(Community::current().await?.is_some())
    }
}
