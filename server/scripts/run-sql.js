const fs = require("node:fs/promises");
const path = require("node:path");
const pool = require("../src/config/db");

async function main() {
    const filename = process.argv[2];
        const allowedFiles = [
            "001_initial.sql",
            "002_seed.sql",
            "003_refresh_tokens.sql"
        ];

    if (!allowedFiles.includes(filename)) {
        throw new Error("Unknown SQL script");
    }

    const sql = await fs.readFile(path.join(__dirname, "../sql", filename), "utf8");
    const client = await pool.connect();
    try {
        await client.query(sql);
        console.log("Completed " + filename);
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

main()
    .catch((error) => {
        console.error("SQL script failed:", error.message);
        process.exitCode = 1;
    })
    .finally(() => pool.end());
