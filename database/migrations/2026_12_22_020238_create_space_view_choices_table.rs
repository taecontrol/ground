use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("space_view_choices", |table| {
            table.id();
            table.foreign_uuid("space_id").references("spaces").cascade_on_delete();
            table.big_integer("person_id");
            table.foreign(["person_id"]).references("people", ["member_id"]);
            table.enumeration("view", ["notes", "board", "list"]);
            table.enumeration("client", ["web"]);
            table.timestamps();
            table.index(["space_id", "person_id", "id"]);
        })
        .await
}
