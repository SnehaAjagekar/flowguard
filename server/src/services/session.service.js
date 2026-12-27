const { randomUUID } = require("node:crypto");

const {
    generateRefreshToken,
    hashRefreshToken
} = require("../utils/refreshToken");

const { generateAccessToken } = require("../utils/token");

// Create a new session after successful login
async function createSession(pool, userId) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const sessionId = randomUUID();

        const refreshToken = generateRefreshToken();

        const tokenHash = hashRefreshToken(refreshToken);

        const sessionResult = await client.query(
            `INSERT INTO auth_sessions (
                id,
                user_id,
                expires_at
            )
            VALUES ($1, $2, NOW() + INTERVAL '7 days')
            RETURNING expires_at`,
            [sessionId, userId]
        );

        await client.query(
            `INSERT INTO refresh_tokens (
                session_id,
                token_hash
            )
            VALUES ($1, $2)`,
            [sessionId, tokenHash]
        );

        const accessToken = generateAccessToken(userId);

        await client.query("COMMIT");

        return {
            accessToken,
            refreshToken,
            expiresAt: sessionResult.rows[0].expires_at
        };

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;

    } finally {
        client.release();
    }
}

// Validate and rotate an existing refresh token
async function rotateRefreshToken(pool, rawToken) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const tokenHash = hashRefreshToken(rawToken);

        // Find and lock the associated session
        const sessionResult = await client.query(
            `SELECT
                s.id,
                s.user_id,
                s.expires_at,
                s.revoked_at,
                s.expires_at <= clock_timestamp() AS expired
             FROM auth_sessions s
             JOIN refresh_tokens r
               ON r.session_id = s.id
             WHERE r.token_hash = $1
             FOR UPDATE OF s`,
            [tokenHash]
        );

        const session = sessionResult.rows[0];

        // Reject unknown, revoked or expired sessions
        if (!session || session.revoked_at || session.expired) {
            await client.query("ROLLBACK");
            return null;
        }

        // Mark the submitted token as used
        const usedToken = await client.query(
            `UPDATE refresh_tokens
             SET used_at = NOW()
             WHERE token_hash = $1
               AND session_id = $2
               AND used_at IS NULL
             RETURNING id`,
            [tokenHash, session.id]
        );

        // A previously used token was submitted again
        if (usedToken.rowCount === 0) {
            await client.query(
                `UPDATE auth_sessions
                 SET revoked_at = NOW()
                 WHERE id = $1`,
                [session.id]
            );

            await client.query("COMMIT");

            return null;
        }

        // Generate replacement refresh token
        const newRefreshToken = generateRefreshToken();

        const newHash = hashRefreshToken(newRefreshToken);

        await client.query(
            `INSERT INTO refresh_tokens (
                session_id,
                token_hash
            )
            VALUES ($1, $2)`,
            [session.id, newHash]
        );

        // Generate a fresh access token
        const accessToken = generateAccessToken(
            session.user_id
        );

        await client.query("COMMIT");

        return {
            accessToken,
            refreshToken: newRefreshToken,
            expiresAt: session.expires_at
        };

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;

    } finally {
        client.release();
    }
}

// Revoke the current login session
async function revokeSession(pool, rawToken) {
    // Convert refresh token into its stored hash
    const tokenHash = hashRefreshToken(rawToken);

    // Revoke the associated session
    const result = await pool.query(
        `UPDATE auth_sessions AS s
         SET revoked_at = NOW()
         FROM refresh_tokens AS r
         WHERE r.session_id = s.id
           AND r.token_hash = $1
           AND s.revoked_at IS NULL
         RETURNING s.id`,
        [tokenHash]
    );

    return result.rowCount > 0;
}

module.exports = {
    createSession,
    rotateRefreshToken,
    revokeSession
};