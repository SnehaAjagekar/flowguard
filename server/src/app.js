const express = require("express");
const cors = require("cors");
const createHealthRouter = require("./routes/health.routes");

function createApp(pool) {
    const app = express();
    app.disable("x-powered-by");
    app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173" }));
    app.use(express.json({ limit: "32kb" }));
    app.use("/api", createHealthRouter(pool));

    app.use((req, res) => {
        res.status(404).json({ error: "Route not found" });
    });

    return app;
}

module.exports = createApp;
