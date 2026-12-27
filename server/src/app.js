const createAuthRouter = require("./routes/auth.routes");
const express = require("express");
const cors = require("cors");
const createHealthRouter = require("./routes/health.routes");
const cookieParser = require("cookie-parser");

function createApp(pool) {
    const app = express();
    app.disable("x-powered-by");
    app.use(cors({
        origin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
        credentials: true
    }));
    app.use(express.json({ limit: "32kb" }));
    app.use(cookieParser());
    app.use("/api/auth", createAuthRouter(pool));
    app.use("/api", createHealthRouter(pool));

    app.use((req, res) => {
        res.status(404).json({ error: "Route not found" });
    });

    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        if (error.type === "entity.parse.failed") {
            return res.status(400).json({ error: "Invalid JSON" });
        }
        if (error.type === "entity.too.large") {
            return res.status(413).json({ error: "Request too large" });
        }
        if (error.status === 415) {
            return res.status(415).json({ error: "Unsupported encoding" });
        }
        console.error("Request failed", error.code || error.name);
        res.status(500).json({ error: "Internal server error" });
    });

    return app;
}

module.exports = createApp;
