const jwt = require('jsonwebtoken');
const sign = (payload, expiresIn = '6h') => jwt.sign(payload, process.env.JWT_SECRET, { expiresIn });
const verify = (t) => jwt.verify(t, process.env.JWT_SECRET);

// RBAC middleware: auth('admin','staff') -> only those roles; auth() -> any valid token
const auth = (...roles) => (req, res, next) => {
  try {
    req.user = verify((req.headers.authorization || '').replace('Bearer ', ''));
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (roles.length && !roles.includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
  next();
};
module.exports = { sign, verify, auth };
