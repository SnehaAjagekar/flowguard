const express = require("express");
const bcrypt = require("bcrypt");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const {
    createSession,
    rotateRefreshToken,
    revokeSession
} = require("../services/session.service");

const requireAuth = require("../middleware/auth.middleware");
// Used for password comparison when an account is missing

const dummyHash = bcrypt.hashSync(
    "dummy-password-for-login-checks",
    12
);

const registration = z.object({
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().toLowerCase().max(255).email(),
    // bcrypt uses at most 72 bytes, including for multibyte characters.
    password: z.string().min(15).max(72).refine(value => Buffer.byteLength(value) <= 72)
}).strict();

// Login validation schema
const loginSchema = z.object({
    email: z.string()
        .trim()
        .toLowerCase()
        .max(255)
        .email(),

    password: z.string()
        .min(1)
        .max(72)
        .refine(value => Buffer.byteLength(value) <= 72)
}).strict();

// Send authentication cookies to the client
function setAuthCookies(res, session) {
    const isProduction =
        process.env.NODE_ENV === "production";

    res.cookie("accessToken", session.accessToken, {
        httpOnly: true,
        secure: isProduction,
        sameSite: "lax",
        maxAge: 15 * 60 * 1000,
        path: "/"
    });

    res.cookie("refreshToken", session.refreshToken, {
        httpOnly: true,
        secure: isProduction,
        sameSite: "lax",
        expires: session.expiresAt,
        path: "/api/auth"
    });
}

// Clear authentication cookies
function clearAuthCookies(res) {
    const isProduction =
        process.env.NODE_ENV === "production";

    res.clearCookie("accessToken", {
        httpOnly: true,
        secure: isProduction,
        sameSite: "lax",
        path: "/"
    });

    res.clearCookie("refreshToken", {
        httpOnly: true,
        secure: isProduction,
        sameSite: "lax",
        path: "/api/auth"
    });
}

module.exports = function createAuthRouter(pool) {
    const router = express.Router();
    const limit = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        message: { error: "Too many registration attempts. Try again later." }
    });

        // Login rate limiter
    const loginLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        standardHeaders: true,
        legacyHeaders: false,

        message: {
            error: "Too many login attempts. Please try again later."
        }
    });

    router.post("/register", limit, async (req, res, next) => {
        const input = registration.safeParse(req.body);
        if (!input.success) {
            return res.status(400).json({
                error: "Provide only name (1-100 characters), valid email and password (minimum 15 characters, maximum 72 UTF-8 bytes)."
            });
        }

        try {
            const { name, email, password } = input.data;
            const hash = await bcrypt.hash(password, 12);
            const result = await pool.query(
                `INSERT INTO users (name, email, password_hash)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (email) DO NOTHING
                 RETURNING id, name, email, created_at`,
                [name, email, hash]
            );
            if (!result.rows.length) {
                return res.status(409).json({ error: "Email already registered" });
            }
            res.status(201).json({ user: result.rows[0] });
        } catch (error) {
            next(error);
        }
    });

    // POST /api/auth/login
    router.post("/login", loginLimiter, async (req, res, next) => {
        try {
            // Step 1: Validate incoming data
            const input = loginSchema.safeParse(req.body);

            if (!input.success) {
                return res.status(400).json({
                    error: "Provide a valid email and password."
                });
            }

            // Step 2: Extract email and password
            const { email, password } = input.data;

            // Step 3: Find the user in PostgreSQL
            const result = await pool.query(
                `SELECT id, name, email, password_hash, created_at
                FROM users
                WHERE email = $1`,
                [email]
            );

            // Step 4: Extract the user record
            const user = result.rows[0];

            // Step 5: Verify password
            const passwordHash = user?.password_hash || dummyHash;

            const isPasswordValid = await bcrypt.compare(
                password,
                passwordHash
            );

            // Step 6: Reject invalid credentials
            if (!user?.password_hash || !isPasswordValid) {
                return res.status(401).json({
                    error: "Invalid email or password."
                });
            }

            // Step 7: Generate JWT access token
            // Create a new login session
            const session = await createSession(pool, user.id);

            // Send access and refresh token cookies
            setAuthCookies(res, session);

            // Step 9: Return safe user details
            return res.status(200).json({
                message: "Login successful",
                user: {
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    created_at: user.created_at
                }
            });

        } catch (error) {
            next(error);
        }
    });

    // GET /api/auth/me
    // Get the currently authenticated user

    router.get("/me", requireAuth, async (req, res, next) => {
        try {
            // Step 1: Get user ID from authentication middleware
            const userId = req.user.id;

            // Step 2: Retrieve user details from PostgreSQL
            const result = await pool.query(
                `SELECT id, name, email, created_at
                FROM users
                WHERE id = $1`,
                [userId]
            );

            // Step 3: Extract the user
            const user = result.rows[0];

            // Step 4: Check whether the account still exists
            if (!user) {
                return res.status(401).json({
                    error: "User account no longer exists."
                });
            }

            // Step 5: Return safe user information
            return res.status(200).json({
                user: {
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    created_at: user.created_at
                }
            });

        } catch (error) {
            next(error);
        }
    });

    // Refresh token rate limiter
    const refreshLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 60,
        standardHeaders: true,
        legacyHeaders: false,
        message: {
            error: "Too many refresh attempts."
        }
    });

    // POST /api/auth/refresh
    router.post("/refresh", refreshLimiter, async (req, res, next) => {
        try {
            // Reject unexpected browser origins
            const origin = req.get("origin");

            const allowedOrigin =
                process.env.CLIENT_ORIGIN ||
                "http://localhost:5173";

            if (origin && origin !== allowedOrigin) {
                return res.status(403).json({
                    error: "Origin not allowed."
                });
            }

            // Require a custom header for CSRF protection
            if (req.get("X-FlowGuard-Request") !== "1") {
                return res.status(403).json({
                    error: "Missing request verification header."
                });
            }

            const refreshToken = req.cookies?.refreshToken;

            if (
                typeof refreshToken !== "string" ||
                !/^[a-f0-9]{128}$/.test(refreshToken)
            ) {
                return res.status(401).json({
                    error: "Authentication required."
                });
            }

            const session = await rotateRefreshToken(
                pool,
                refreshToken
            );

            if (!session) {
                return res.status(401).json({
                    error: "Invalid or expired session."
                });
            }

            setAuthCookies(res, session);

            return res.status(200).json({
                message: "Tokens refreshed successfully."
            });

        } catch (error) {
            next(error);
        }
    });

    // POST /api/auth/logout
    router.post("/logout", async (req, res, next) => {
        try {
            // Step 1: Validate request origin
            const origin = req.get("origin");

            const allowedOrigin =
                process.env.CLIENT_ORIGIN ||
                "http://localhost:5173";

            if (origin && origin !== allowedOrigin) {
                return res.status(403).json({
                    error: "Origin not allowed."
                });
            }

            // Step 2: Verify custom request header
            if (req.get("X-FlowGuard-Request") !== "1") {
                return res.status(403).json({
                    error: "Missing request verification header."
                });
            }

            // Step 3: Read refresh token
            const refreshToken = req.cookies?.refreshToken;

            // Step 4: Revoke the session if a token exists
            if (
                typeof refreshToken === "string" &&
                /^[a-f0-9]{128}$/.test(refreshToken)
            ) {
                await revokeSession(pool, refreshToken);
            }

            // Step 5: Clear authentication cookies
            clearAuthCookies(res);

            // Step 6: Return successful response
            return res.status(200).json({
                message: "Logout successful."
            });

        } catch (error) {
            next(error);
        }
    });

    return router;
};
