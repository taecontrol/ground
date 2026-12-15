use laravel::db::seeder;
use laravel::model::create;

use crate::models::{Community, Person};

#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    create!(Community { name: "Acme" }).await?;
    Person::factory().count(3).create().await?;

    Ok(())
}
