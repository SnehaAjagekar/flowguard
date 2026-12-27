const express = require("express");
const bcrypt = require("bcrypt");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const { generateAccessToken } = require("../utils/token");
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
        const accessToken = generateAccessToken(user.id);

        // Step 8: Store token in an HTTP-only cookie
        res.cookie("accessToken", accessToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            maxAge: 15 * 60 * 1000,
            path: "/"
        });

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


    return router;
};
