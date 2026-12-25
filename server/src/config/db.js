require("dotenv").config();
const { Pool } = require("pg");

// One reusable connection pool for the application.
const pool = new Pool({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || "flowguard",
    user: process.env.DB_USER || "postgres",
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 5000
});

pool.on("error", (error) => {
    console.error("Unexpected database connection error:", error.message);
});

module.exports = pool;
