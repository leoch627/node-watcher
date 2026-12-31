const express = require('express');
const authService = require('../services/auth');
const oidcService = require('../services/oidc');
const logger = require('../utils/logger');

const router = express.Router();

router.get('/session', (req, res) => {
  const authenticated = authService.isAuthenticated(req);
  res.status(authenticated ? 200 : 401).json({
    success: authenticated,
    authenticated,
    authEnabled: authService.enabled,
    oidc: oidcService.enabled,
    username: authenticated && authService.enabled ? authService.username : null
  });
});

router.post('/login', (req, res) => {
  const result = authService.authenticate(req.body?.username, req.body?.password, req.ip);
  if (!result.ok) {
    return res.status(result.blocked ? 429 : 401).json({
      success: false,
      error: result.blocked ? '登录尝试过多，请稍后再试' : '用户名或密码错误'
    });
  }
  if (authService.enabled) {
    authService.setSessionCookie(res, authService.createToken(), authService.cookieSecure || req.secure);
  }
  return res.json({ success: true, username: authService.enabled ? authService.username : null });
});

router.post('/logout', (req, res) => {
  authService.clearSessionCookie(res, authService.cookieSecure || req.secure);
  res.json({ success: true });
});

// Single sign-on. Without OIDC_* these routes do not exist (requests fall through as before).
// Both only ever redirect to the configured provider or to fixed addresses of the dashboard.
const cookieSecure = req => authService.cookieSecure || req.secure;
const ssoOnly = (req, res, next) => {
  if (!oidcService.enabled) return next('route');
  res.setHeader('Cache-Control', 'no-store');
  return next();
};
function ssoFailed(res, error) {
  const code = error instanceof oidcService.OidcError ? error.code : 'provider';
  logger.warn(`SSO login failed: ${code === error.code ? error.message : 'unexpected error'}`);
  res.redirect(`/?sso_error=${code}`);
}

router.get('/oidc/login', ssoOnly, async (req, res) => {
  try {
    const { url, cookie } = await oidcService.start();
    oidcService.setFlowCookie(res, cookie, cookieSecure(req));
    res.redirect(url);
  } catch (error) {
    ssoFailed(res, error);
  }
});

router.get('/oidc/callback', ssoOnly, async (req, res) => {
  let failure = null;
  try {
    const user = await oidcService.finish(req.query, oidcService.getFlowCookie(req));
    logger.info(`SSO login: ${user}`);
    authService.setSessionCookie(res, authService.createToken(), cookieSecure(req));
  } catch (error) {
    failure = error;
  }
  oidcService.setFlowCookie(res, '', cookieSecure(req));
  if (failure) return ssoFailed(res, failure);
  return res.redirect('/');
});

module.exports = router;
