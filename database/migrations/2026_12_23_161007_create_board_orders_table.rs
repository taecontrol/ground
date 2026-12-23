use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query("LOCK TABLE notes IN SHARE ROW EXCLUSIVE MODE").statement().await?;
    tx.schema()
        .create("board_orders", |table| {
            table.id();
            table.foreign_uuid("space_id").references("spaces").cascade_on_delete();
            table.integer("state");
            table.boolean("current").default(true);
            table.jsonb("cards");
            table.foreign_id("author").nullable().references("members");
            table.string("client");
            table.foreign_id("credential").nullable();
            table.foreign(["credential", "author", "client"]).references("credentials", ["id", "agent_id", "name"]);
            table.timestamp("at");
            table.index(["space_id"]);
            table.check("board_order_has_source", db::raw!(
                "(author IS NULL AND client = 'migration' AND credential IS NULL)
                 OR (author IS NOT NULL AND ((client = 'web' AND credential IS NULL) OR credential IS NOT NULL))"
            ));
        })
        .await?;
    tx.query("CREATE UNIQUE INDEX board_current_order ON board_orders (space_id, state) WHERE current")
        .statement().await?;
    tx.query(
        "INSERT INTO board_orders (space_id, state, cards, client, at)
         SELECT n.space_id, n.state, jsonb_agg(jsonb_build_object('number', n.number, 'movement', gen_random_uuid())
           ORDER BY (n.number = s.guide_note) DESC NULLS LAST, n.text_at DESC, n.number DESC), 'migration', now()
         FROM notes n JOIN spaces s ON n.space_id = s.id
         WHERE n.state IS NOT NULL AND n.trashed_at IS NULL GROUP BY n.space_id, n.state",
    ).statement().await?;
    tx.query(
        "CREATE VIEW board_positions AS
         SELECT space_id AS board_space, state AS board_state, (card->>'number')::bigint AS board_number,
             (card->>'movement')::uuid AS movement, position
         FROM board_orders CROSS JOIN LATERAL jsonb_array_elements(cards) WITH ORDINALITY AS items(card, position)
         WHERE current",
    ).statement().await?;
    Ok(())
}
