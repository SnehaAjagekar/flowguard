require("dotenv").config();
const createApp = require("./app");
const pool = require("./config/db");

const port = Number(process.env.PORT || 5000);
const server = createApp(pool).listen(port, "127.0.0.1", () => {
    console.log("FlowGuard API: http://localhost:" + port);
});

function shutdown() {
    server.close(async () => {
        await pool.end();
    });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
