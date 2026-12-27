const jwt = require("jsonwebtoken");

// Read and validate the JWT secret
function getAccessSecret() {
    const secret = process.env.JWT_ACCESS_SECRET;

    if (!secret || secret.length < 64) {
        throw new Error("JWT access secret is missing or too short");
    }

    return secret;
}

// Generate an access token
function generateAccessToken(userId) {
    const token = jwt.sign(
        {
            sub: String(userId)
        },
        getAccessSecret(),
        {
            expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
            algorithm: "HS256",
            issuer: "flowguard-api",
            audience: "flowguard-client"
        }
    );

    return token;
}

// Verify an access token
function verifyAccessToken(token) {
    return jwt.verify(
        token,
        getAccessSecret(),
        {
            algorithms: ["HS256"],
            issuer: "flowguard-api",
            audience: "flowguard-client"
        }
    );
}

module.exports = {
    generateAccessToken,
    verifyAccessToken
};