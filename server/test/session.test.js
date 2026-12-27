const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomBytes, randomUUID } = require("node:crypto");
const bcrypt = require("bcrypt");
const createApp = require("../src/app");
const { hashRefreshToken } = require("../src/utils/refreshToken");
const { verifyAccessToken } = require("../src/utils/token");
const { createSession, rotateRefreshToken, revokeSession } = require("../src/services/session.service");

process.env.JWT_ACCESS_SECRET = randomBytes(64).toString("hex");
process.env.JWT_ACCESS_EXPIRES_IN = "15m";

test("PostgreSQL session lifecycle", { skip: process.env.TEST_DB !== "1" }, async t => {
    const pool = require("../src/config/db");
    const email = randomUUID() + "@example.invalid";
    const password = randomUUID();
    let userId;

    // Service calls commit independently. Delete only the generated fixture.
    t.after(async () => {
        try {
            if (userId) {
                await pool.query("DELETE FROM users WHERE id = $1 AND email = $2", [userId, email]);
                const remaining = await pool.query("SELECT id FROM auth_sessions WHERE user_id = $1", [userId]);
                assert.equal(remaining.rowCount, 0);
            }
        } finally {
            await pool.end();
        }
    });

    const user = await pool.query(
        "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id",
        ["Session test", email, await bcrypt.hash(password, 4)]
    );
    userId = user.rows[0].id;
    const start = () => createSession(pool, userId);
    const rotate = session => rotateRefreshToken(pool, session.refreshToken);

    await t.test("stores the refresh hash and signs the correct identity", async () => {
        const session = await start();
        assert.equal(verifyAccessToken(session.accessToken).sub, String(userId));
        const stored = await pool.query(
            "SELECT token_hash FROM refresh_tokens JOIN auth_sessions s ON session_id = s.id WHERE s.user_id = $1",
            [userId]
        );
        assert.equal(stored.rowCount, 1);
        assert.equal(stored.rows[0].token_hash, hashRefreshToken(session.refreshToken));
        assert.notEqual(stored.rows[0].token_hash, session.refreshToken);
    });

    await t.test("rotation preserves the original expiry", async () => {
        const first = await start();
        const next = await rotate(first);
        assert.notEqual(next.refreshToken, first.refreshToken);
        assert.deepEqual(next.expiresAt, first.expiresAt);
    });

    await t.test("reusing a spent token revokes its replacement", async () => {
        const first = await start();
        const next = await rotate(first);
        assert.equal(await rotate(first), null);
        assert.equal(await rotate(next), null);
    });

    await t.test("concurrent refreshes yield one success and revoke the session on reuse", async () => {
        const session = await start();
        const results = await Promise.all([rotate(session), rotate(session)]);
        const successful = results.filter(Boolean);
        assert.equal(successful.length, 1);
        assert.equal(await rotate(successful[0]), null);
    });

    await t.test("logout leaves the other device active", async () => {
        const laptop = await start();
        const phone = await start();
        assert.equal(await revokeSession(pool, laptop.refreshToken), true);
        assert.equal(await rotate(laptop), null);
        assert.ok(await rotate(phone));
    });

    await t.test("HTTP login, protected profile, refresh and repeated logout", async () => {
        const server = createApp(pool).listen(0, "127.0.0.1");
        await once(server, "listening");
        try {
            const url = "http://127.0.0.1:" + server.address().port + "/api/auth/";
            const post = (path, cookie, headers = {}) => fetch(url + path, {
                method: "POST", headers: { cookie, "X-FlowGuard-Request": "1", ...headers }
            });
            const cookiePair = (response, name) => response.headers.getSetCookie()
                .find(value => value.startsWith(name + "=")).split(";")[0];

            assert.equal((await fetch(url + "me")).status, 401);
            const login = await fetch(url + "login", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password })
            });
            assert.equal(login.status, 200);
            const profile = await fetch(url + "me", {
                headers: { cookie: cookiePair(login, "accessToken") }
            });
            assert.equal(profile.status, 200);
            assert.equal((await profile.json()).user.id, userId);
            const renewed = await post("refresh", cookiePair(login, "refreshToken"));
            assert.equal(renewed.status, 200);
            const cookie = cookiePair(renewed, "refreshToken");
            assert.equal((await post("logout", cookie, { origin: "https://invalid.example" })).status, 403);
            const logout = await post("logout", cookie);
            assert.equal(logout.status, 200);
            for (const name of ["accessToken", "refreshToken"]) {
                assert.equal(cookiePair(logout, name), name + "=");
            }
            assert.equal((await post("refresh", cookie)).status, 401);
            assert.equal((await post("logout", "")).status, 200);
        } finally {
            await new Promise(resolve => server.close(resolve));
        }
    });
});
