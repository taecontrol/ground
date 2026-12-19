use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema().create("oauth_clients", |table| {
        table.id();
        table.string("identifier").unique();
        table.string("name");
        table.jsonb("redirects");
        table.timestamps();
    }).await?;
    tx.schema().create("credentials", |table| {
        table.id();
        table.binary("token_digest").unique();
        table.foreign_id("agent_id").references("agents").column("member_id");
        table.foreign_id("authorized_by").references("people").column("member_id");
        table.text("client_id");
        table.string("name");
        table.text("callback");
        table.text("resource");
        table.timestamp("expires_at").nullable();
        table.timestamp("revoked_at").nullable();
        table.foreign_id("revoked_by").nullable().references("people").column("member_id");
        table.enumeration("revoked_through",["web","code_reuse","removal"]).nullable();
        table.timestamps();
        table.index(["agent_id","revoked_at"]);
    }).await?;
    tx.schema().create("oauth_decisions",|table|{
        table.id();
        table.uuid("ticket").unique();
        table.foreign_id("owner_id").references("people").column("member_id");
        table.foreign_id("agent_id").nullable().references("agents").column("member_id");
        table.text("client_id");
        table.string("name");
        table.text("redirect_uri");
        table.text("resource");
        table.string("challenge");
        table.boolean("permanent");
        table.binary("code_digest").nullable().unique();
        table.timestamp("expires_at");
        table.timestamp("invalidated_at").nullable();
        table.foreign_id("credential_id").nullable().unique().references("credentials");
        table.timestamps();
        table.index(["agent_id"]);
    }).await
}
