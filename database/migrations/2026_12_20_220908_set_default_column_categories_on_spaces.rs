use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("spaces", |table| {
            table
                .jsonb("states")
                .default(
                    r#"[
                        {"id":1,"en":"To do","es":"Por hacer","category":"pending"},
                        {"id":2,"en":"Doing","es":"En curso","category":"in_progress"},
                        {"id":3,"en":"Done","es":"Terminada","category":"finished"}
                    ]"#,
                )
                .change();
        })
        .await
}
