const express = require("express");
const bcrypt = require("bcrypt");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");

const registration = z.object({
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().toLowerCase().max(255).email(),
    // bcrypt uses at most 72 bytes, including for multibyte characters.
    password: z.string().min(15).max(72).refine(value => Buffer.byteLength(value) <= 72)
}).strict();

module.exports = function createAuthRouter(pool) {
    const router = express.Router();
    const limit = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        message: { error: "Too many registration attempts. Try again later." }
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
    return router;
};
