const jwt = require('jsonwebtoken');

const generateToken = (userId, rawToken) => {
  const payload = { userId };
  if (rawToken) {
    payload.rawToken = rawToken;
  }
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
};

const verifyToken = (token) => {
  return jwt.verify(token, process.env.JWT_SECRET);
};

module.exports = {
  generateToken,
  verifyToken,
};
