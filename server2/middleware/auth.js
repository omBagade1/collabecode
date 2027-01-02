const { jwtVerify, createRemoteJWKSet } = require('jose');

function authRequired() {
  return (
    process.env.REQUIRE_AUTH === 'true' ||
    process.env.NODE_ENV === 'production'
  );
}

function getBearerToken(req) {
  const header = req.headers && req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

async function verifyAccessToken(token) {
  if (!token) {
    throw new Error('Missing access token');
  }

  if (process.env.JWT_SECRET || process.env.SUPABASE_JWT_SECRET) {
    const secret = new TextEncoder().encode(
      process.env.JWT_SECRET || process.env.SUPABASE_JWT_SECRET
    );
    const result = await jwtVerify(token, secret, {
      algorithms: ['HS256'],
    });
    return result.payload;
  }

  if (process.env.JWKS_URL || process.env.SUPABASE_URL) {
    const jwksUrl = process.env.JWKS_URL
      ? new URL(process.env.JWKS_URL)
      : new URL('/auth/v1/.well-known/jwks.json', process.env.SUPABASE_URL);
    const jwks = createRemoteJWKSet(
      jwksUrl
    );
    const result = await jwtVerify(token, jwks);
    return result.payload;
  }

  throw new Error('Authentication is enabled but JWT_SECRET or JWKS_URL is missing');
}

function requireAuth(req, res, next) {
  if (!authRequired()) {
    req.user = { id: 'local-dev', role: 'owner' };
    next();
    return;
  }

  const token = getBearerToken(req);
  verifyAccessToken(token)
    .then((payload) => {
      const userId = payload.sub;
      if (typeof userId !== 'string' || !userId) {
        throw new Error('Access token has no subject');
      }
      req.user = { id: userId, payload };
      next();
    })
    .catch((err) => {
      res.status(401).json({ error: err.message || 'Invalid access token' });
    });
}

async function verifyWebSocketToken(token) {
  if (!authRequired()) {
    return { id: 'local-dev', role: 'owner' };
  }
  const payload = await verifyAccessToken(token);
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Access token has no subject');
  }
  return { id: payload.sub, payload };
}

module.exports = {
  authRequired,
  requireAuth,
  verifyAccessToken,
  verifyWebSocketToken,
};
