import { config } from '../config.js';
import { HttpError, ensure } from '../lib/http.js';
import { sessionId } from '../lib/utils.js';
import { generateOpaqueToken, signJwt, verifyJwt, verifyPassword } from '../lib/security.js';
import { getUserById, getUserByUsername } from './reference-service.js';
import { writeAuditLog } from './audit-service.js';
import { one, run } from '../db/database.js';
import { hashOpaqueToken } from '../lib/field-crypto.js';
import { checkRateLimit } from '../lib/rate-limit.js';

function persistRefreshToken(userId, refreshToken, context) {
  const expiresAt = new Date(Date.now() + config.refreshTokenExpiresInSeconds * 1000).toISOString();
  run(
    `
      INSERT INTO auth_refresh_token (user_id, token_hash, expires_at, user_agent, ip_address)
      VALUES (?, ?, ?, ?, ?)
    `,
    [userId, hashOpaqueToken(refreshToken), expiresAt, context.userAgent, context.ip]
  );
  return expiresAt;
}

function revokeRefreshToken(refreshToken) {
  run(
    `
      UPDATE auth_refresh_token
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE token_hash = ? AND revoked_at IS NULL
    `,
    [hashOpaqueToken(refreshToken)]
  );
}

function recordLoginAttempt(username, context, succeeded, failureReason = null) {
  run(
    `
      INSERT INTO login_attempt (username, ip_address, succeeded, failure_reason)
      VALUES (?, ?, ?, ?)
    `,
    [username ?? '', context.ip, succeeded ? 1 : 0, failureReason]
  );
}

function issueSession(user, context) {
  const sid = sessionId();
  const token = signJwt(
    {
      sub: user.id,
      username: user.username,
      roles: user.roles,
      deptId: user.deptId,
      sessionId: sid
    },
    config.jwtSecret,
    config.tokenExpiresInSeconds
  );
  const refreshToken = generateOpaqueToken();
  const refreshExpiresAt = persistRefreshToken(user.id, refreshToken, context);

  return {
    token,
    refreshToken,
    expiresInSeconds: config.tokenExpiresInSeconds,
    refreshExpiresAt,
    user: {
      ...user,
      sessionId: sid
    }
  };
}

export function login(username, password, context) {
  checkRateLimit({
    key: `login:${context.ip}`,
    maxRequests: config.loginRateLimitMax,
    windowMs: config.loginRateLimitWindowMs,
    errorCode: 'LOGIN_RATE_LIMITED',
    message: '登录失败次数过多，请稍后重试'
  });

  const user = getUserByUsername(username);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    recordLoginAttempt(username, context, false, '用户名或密码错误');
    writeAuditLog({
      actor: null,
      context,
      operationType: 'LOGIN_FAILED',
      operationDesc: '用户登录失败',
      businessType: 'AUTH',
      operationData: { username },
      result: 'fail',
      errorMessage: '用户名或密码错误'
    });
    throw new HttpError(401, 'AUTH_FAILED', '用户名或密码错误');
  }
  ensure(user.status === 1, 403, 'ACCOUNT_DISABLED', '账号已被禁用');

  run(
    `
      UPDATE sys_user
      SET last_login_time = CURRENT_TIMESTAMP, last_login_ip = ?
      WHERE id = ?
    `,
    [context.ip, user.id]
  );

  recordLoginAttempt(username, context, true);
  const session = issueSession(user, context);
  const actor = session.user;
  writeAuditLog({
    actor,
    context,
    operationType: 'LOGIN',
    operationDesc: '用户登录系统',
    businessType: 'AUTH',
    businessId: user.id,
    operationData: { username: user.username }
  });

  return session;
}

export function authenticateRequest(req) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw new HttpError(401, 'UNAUTHORIZED', '缺少或无效的认证令牌');
  }
  const token = header.slice(7);
  const payload = verifyJwt(token, config.jwtSecret);
  const user = getUserById(payload.sub);
  if (!user) {
    throw new HttpError(401, 'UNAUTHORIZED', '用户不存在');
  }
  return {
    ...user,
    sessionId: payload.sessionId
  };
}

export function getActorFromToken(token) {
  const payload = verifyJwt(token, config.jwtSecret);
  return getUserById(payload.sub);
}

export function refreshSession(refreshToken, context) {
  ensure(refreshToken, 400, 'REFRESH_TOKEN_REQUIRED', '缺少刷新令牌');
  const record = one(
    `
      SELECT user_id, expires_at, revoked_at
      FROM auth_refresh_token
      WHERE token_hash = ?
    `,
    [hashOpaqueToken(refreshToken)]
  );
  ensure(record, 401, 'REFRESH_TOKEN_INVALID', '刷新令牌无效');
  ensure(!record.revoked_at, 401, 'REFRESH_TOKEN_REVOKED', '刷新令牌已吊销');
  ensure(new Date(record.expires_at).valueOf() > Date.now(), 401, 'REFRESH_TOKEN_EXPIRED', '刷新令牌已过期');

  const user = getUserById(record.user_id);
  ensure(user, 401, 'UNAUTHORIZED', '用户不存在');
  revokeRefreshToken(refreshToken);
  const session = issueSession(user, context);
  writeAuditLog({
    actor: session.user,
    context,
    operationType: 'TOKEN_REFRESH',
    operationDesc: '刷新访问令牌',
    businessType: 'AUTH',
    businessId: user.id
  });
  return session;
}

export function logout(refreshToken, actor, context) {
  if (refreshToken) {
    revokeRefreshToken(refreshToken);
  }
  writeAuditLog({
    actor,
    context,
    operationType: 'LOGOUT',
    operationDesc: '退出登录',
    businessType: 'AUTH',
    businessId: actor.id
  });
  return { success: true };
}
