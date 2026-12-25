const express = require("express");

function createHealthRouter(pool) {
    const router = express.Router();

    // Liveness: the Express process can respond without PostgreSQL.
    router.get("/health", (req, res) => {
        res.status(200).json({
            status: "healthy",
            service: "FlowGuard",
            timestamp: new Date().toISOString()
        });
    });

    // Readiness: verify PostgreSQL with a real SQL query.
    router.get("/health/db", async (req, res) => {
        try {
            const result = await pool.query("SELECT NOW() AS server_time");
            res.status(200).json({
                status: "connected",
                serverTime: result.rows[0].server_time
            });
        } catch (error) {
            // Keep connection details out of public HTTP responses.
            console.error("Database check failed:", error.message);
            res.status(503).json({ status: "disconnected" });
        }
    });

    return router;
}

module.exports = createHealthRouter;
