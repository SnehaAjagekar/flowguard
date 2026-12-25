const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const createApp = require("../src/app");

async function withServer(pool, run) {
    const server = createApp(pool).listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
        await run("http://127.0.0.1:" + server.address().port);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

test("GET /api/health does not require a database", async () => {
    await withServer({}, async (url) => {
        const response = await fetch(url + "/api/health");
        assert.equal(response.status, 200);
        assert.equal((await response.json()).status, "healthy");
    });
});

test("GET /api/health/db reports connection success", async () => {
    const pool = { query: async (sql) => {
        assert.equal(sql, "SELECT NOW() AS server_time");
        return { rows: [{ server_time: "2026-01-01T00:00:00Z" }] };
    }};
    await withServer(pool, async (url) => {
        const response = await fetch(url + "/api/health/db");
        assert.equal(response.status, 200);
        assert.equal((await response.json()).status, "connected");
    });
});

test("GET /api/health/db returns 503 when PostgreSQL is unavailable", async () => {
    const pool = { query: async () => { throw new Error("test connection failure"); } };
    await withServer(pool, async (url) => {
        const response = await fetch(url + "/api/health/db");
        assert.equal(response.status, 503);
        assert.deepEqual(await response.json(), { status: "disconnected" });
    });
});
