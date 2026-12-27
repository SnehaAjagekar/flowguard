const crypto = require("node:crypto");

// Generate a random refresh token
function generateRefreshToken() {
    return crypto.randomBytes(64).toString("hex");
}

// Convert a refresh token into a database-safe hash
function hashRefreshToken(token) {
    return crypto
        .createHash("sha256")
        .update(token)
        .digest("hex");
}

module.exports = {
    generateRefreshToken,
    hashRefreshToken
};