const { randomBytes } = require("node:crypto");

// Temporary JWT configuration for testing
process.env.JWT_ACCESS_SECRET = randomBytes(64).toString("hex");
process.env.JWT_ACCESS_EXPIRES_IN = "15m";

const { verifyAccessToken } = require("../src/utils/token");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const bcrypt = require("bcrypt");
const createApp = require("../src/app");

// Helper function to start a temporary test server
async function startServer(t, pool) {
    const server = createApp(pool).listen(0, "127.0.0.1");

    await once(server, "listening");

    t.after(() => {
        return new Promise(resolve => server.close(resolve));
    });

    const port = server.address().port;

    return async function login(body) {
        return fetch(
            `http://127.0.0.1:${port}/api/auth/login`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(body)
            }
        );
    };
}

// Test 1: Successful login
test("Login succeeds with correct credentials", async t => {
    const password = "TestPassword123!";
    const hash = await bcrypt.hash(password, 4);

    const pool = {
    // Simulate finding a registered user
        query: async (sql, values) => {
            assert.equal(values[0], "test@example.com");

            return {
                rows: [{
                    id: "1",
                    name: "Test User",
                    email: "test@example.com",
                    password_hash: hash,
                    created_at: "2026-01-01T00:00:00Z"
                }]
            };
        },

        // Simulate a database transaction
        connect: async () => ({
            query: async (sql) => {
                if (sql.includes("INSERT INTO auth_sessions")) {
                    return {
                        rows: [{
                            expires_at: new Date(
                                Date.now() + 7 * 24 * 60 * 60 * 1000
                            )
                        }]
                    };
                }

                if (
                    sql.includes("INSERT INTO refresh_tokens") ||
                    ["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)
                ) {
                    return {
                        rows: [],
                        rowCount: 1
                    };
                }

                throw new Error("Unexpected SQL query in test");
            },

            release: () => {}
        })
    };

    const login = await startServer(t, pool);

    const response = await login({
        email: "TEST@example.com",
        password
    });

    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.message, "Login successful");
    assert.equal(data.user.email, "test@example.com");
    assert.equal(data.user.password_hash, undefined);

    // Check whether the server sends a cookie
    const cookies = response.headers.getSetCookie();
    const cookie = cookies.find(value => value.startsWith("accessToken="));
    const refresh = cookies.find(value => value.startsWith("refreshToken="));
    assert.ok(refresh);
    assert.match(refresh, /^refreshToken=[a-f0-9]{128};/);
    assert.match(refresh, /; HttpOnly/i);
    assert.match(refresh, /; SameSite=Lax/i);
    assert.match(refresh, /; Path=\/api\/auth;/i);

    assert.ok(cookie);

    // Check cookie configuration
    assert.match(cookie, /^accessToken=/);
    assert.match(cookie, /; HttpOnly/i);
    assert.match(cookie, /; SameSite=Lax/i);
    assert.match(cookie, /; Max-Age=900\b/i);

    // Extract JWT from the cookie
    const token = cookie
        .split(";")[0]
        .slice("accessToken=".length);

    // Verify the JWT
    const claims = verifyAccessToken(token);

    // Check user identity
    assert.equal(claims.sub, data.user.id);

    // Check token validity duration
    assert.equal(claims.exp - claims.iat, 900);

    // Ensure token is absent from JSON response
    assert.ok(!JSON.stringify(data).includes(token));
});

// Test 2: Incorrect password
test("Login rejects incorrect password", async t => {
    const hash = await bcrypt.hash("CorrectPassword123!", 4);

    const pool = {
        query: async () => ({
            rows: [{
                id: "1",
                password_hash: hash
            }]
        })
    };

    const login = await startServer(t, pool);

    const response = await login({
        email: "test@example.com",
        password: "WrongPassword123!"
    });

    assert.equal(response.status, 401);
    assert.equal(response.headers.get("set-cookie"), null);

    assert.deepEqual(await response.json(), {
        error: "Invalid email or password."
    });
});

// Test 3: Unknown user
test("Login rejects an unregistered email", async t => {
    const pool = {
        query: async () => ({
            rows: []
        })
    };

    const login = await startServer(t, pool);

    const response = await login({
        email: "unknown@example.com",
        password: "TestPassword123!"
    });

    assert.equal(response.status, 401);
    assert.equal(response.headers.get("set-cookie"), null);

    assert.deepEqual(await response.json(), {
        error: "Invalid email or password."
    });
});

// Test 4: Invalid input
test("Login rejects invalid input", async t => {
    const login = await startServer(t, {});

    const response = await login({
        email: "invalid-email",
        password: ""
    });

    assert.equal(response.status, 400);
});

// Test 5: Rate limiting
test("Login limits repeated attempts", async t => {
    const login = await startServer(t, {});

    for (let i = 0; i < 10; i++) {
        const response = await login({});

        assert.equal(response.status, 400);
    }

    const response = await login({});

    assert.equal(response.status, 429);
});