const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const bcrypt = require("bcrypt");
const createApp = require("../src/app");

async function start(t, db) {
    const server = createApp(db).listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => new Promise(resolve => server.close(resolve)));
    return body => fetch("http://127.0.0.1:" + server.address().port + "/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body)
    });
}

const account = { name: " Test ", email: randomUUID() + "@example.com", password: randomUUID() };

test("reject bad requests before querying and throttle attempt 11", async t => {
    let queries = 0;
    const post = await start(t, { query() { queries++; } });
    assert.equal((await post("{")).status, 400);
    for (const body of [{}, {}, { ...account, role: "owner" }, { ...account, email: "invalid" },
        { ...account, name: " " }, { ...account, password: "short" },
        { ...account, password: "\u00e9".repeat(37) }, {}, {}, {}]) {
        assert.equal((await post(body)).status, 400);
    }
    assert.equal((await post(account)).status, 429);
    assert.equal(queries, 0);
});

test("database errors stay private", async t => {
    const post = await start(t, { query() { throw new Error("private details"); } });
    const response = await post(account);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "Internal server error" });
});

test("register and reject duplicate in PostgreSQL", { skip: process.env.TEST_DB !== "1" }, async t => {
    const pool = require("../src/config/db");
    t.after(() => pool.end());
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const post = await start(t, client);
        const response = await post({ ...account, email: " " + account.email.toUpperCase() + " " });
        assert.equal(response.status, 201);
        const data = await response.json();
        const { rows } = await client.query("SELECT * FROM users WHERE email = $1", [account.email]);
        assert.equal(rows.length, 1);
        const { id, created_at, password_hash } = rows[0];
        assert.deepEqual(data, { user: { id, name: "Test", email: account.email, created_at: created_at.toISOString() } });
        assert.ok(await bcrypt.compare(account.password, password_hash));
        assert.equal((await post(account)).status, 409);
    } finally {
        try { await client.query("ROLLBACK"); } finally { client.release(); }
    }
});
