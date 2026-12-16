use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("people", |table| {
            table.timestamp("sessions_ended_at").nullable();
            table.string("kept_session").nullable();

            table.check(
                "people_ending_sessions_keeps_one",
                db::raw!("(sessions_ended_at IS NULL) = (kept_session IS NULL)"),
            );
        })
        .await
}
