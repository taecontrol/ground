use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("note_counter", |table| {
            table.small_integer("id").primary();
            table.big_integer("last");

            table.check("note_counter_has_one_row", db::raw!("id = 1"));
            table.check("note_counter_never_goes_below_zero", db::raw!("last >= 0"));
        })
        .await?;
    tx.query("INSERT INTO note_counter (id, last) VALUES (1, 0)")
        .statement()
        .await?;

    tx.schema()
        .create("notes", |table| {
            table.uuid("id").primary();
            table.big_integer("number").unique();
            table.foreign_uuid("space_id").references("spaces").cascade_on_delete();
            table.foreign_id("created_by").references("members");
            table.enumeration("created_client", ["web"]);
            table.string("title").length(200);
            table.text("body");
            table.jsonb("tags").default("[]");
            table.integer("text_version");
            table.integer("text_group");
            table.foreign_id("text_by").references("members");
            table.enumeration("text_client", ["web"]);
            table.timestamp("text_at");
            table.uuid("text_opening").nullable();
            table.uuid("text_request").nullable();
            table.timestamps();

            table.index(["space_id", "text_at"]);
            table.check("notes_number_is_positive", db::raw!("number > 0"));
            table.check(
                "notes_text_group_starts_at_or_before_the_version",
                db::raw!("text_group BETWEEN 1 AND text_version"),
            );
        })
        .await?;

    tx.schema()
        .create("note_versions", |table| {
            table.id();
            table.foreign_uuid("note_id").references("notes").cascade_on_delete();
            table.string("title").length(200);
            table.text("body");
            table.jsonb("tags");
            table.integer("text_version");
            table.integer("text_group");
            table.foreign_id("text_by").references("members");
            table.enumeration("text_client", ["web"]);
            table.timestamp("text_at");
            table.uuid("text_opening").nullable();
            table.uuid("text_request").nullable();
            table.timestamps();

            table.unique(["note_id", "text_version"]);
            table.index(["note_id", "text_request"]);
        })
        .await?;

    tx.schema()
        .create("create_receipts", |table| {
            table.id();
            table.binary("key_digest").unique();
            table.binary("input_digest");
            table.foreign_uuid("note_id").nullable().references("notes").null_on_delete();
            table.timestamps();
        })
        .await
}
