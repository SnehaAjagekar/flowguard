const { verifyAccessToken } = require("../utils/token");

function requireAuth(req, res, next) {
    try {
        // Step 1: Read the access token from cookies
        const token = req.cookies?.accessToken;

        // Step 2: Check whether the token exists
        if (!token) {
            return res.status(401).json({
                error: "Authentication required."
            });
        }

        // Step 3: Verify the JWT
        const decoded = verifyAccessToken(token);

        // Step 4: Validate the user identity
        if (
            typeof decoded.sub !== "string" ||
            !/^[1-9]\d*$/.test(decoded.sub)
        ) {
            return res.status(401).json({
                error: "Invalid access token."
            });
        }

        // Step 5: Attach user identity to the request
        req.user = {
            id: decoded.sub
        };

        // Step 6: Continue to the route handler
        next();

    } catch (error) {
        // Handle expired tokens
        if (error.name === "TokenExpiredError") {
            return res.status(401).json({
                error: "Access token expired."
            });
        }

        // Handle invalid tokens
        if (
            error.name === "JsonWebTokenError" ||
            error.name === "NotBeforeError"
        ) {
            return res.status(401).json({
                error: "Invalid access token."
            });
        }

        // Forward unexpected errors
        next(error);
    }
}

module.exports = requireAuth;