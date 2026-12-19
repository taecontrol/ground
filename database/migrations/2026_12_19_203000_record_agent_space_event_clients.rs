use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("space_events", |table| {
            table.drop_check("space_events_client_check");
            table.foreign_id("credential_id").nullable();
            table
                .foreign(["credential_id", "actor_id", "client"])
                .references("credentials", ["id", "agent_id", "name"]);
            table.check(
                "space_event_client_has_source",
                db::raw!("credential_id IS NOT NULL OR client = 'web'"),
            );
        })
        .await
}
