const jwt = require("jsonwebtoken");
const authorize = require("./authorize");

const authMiddleware = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        message: "Access denied. No token provided.",
      });
    }

    const token = authHeader.split(" ")[1];

    if (!token) {
      return res.status(401).json({
        message: "Access denied. Invalid token format.",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        message: "Token has expired. Please log in again.",
      });
    }
    return res.status(401).json({
      message: "Invalid or malformed token.",
    });
  }
};

authMiddleware.authMiddleware = authMiddleware;
authMiddleware.authorize = authorize;

module.exports = authMiddleware;
