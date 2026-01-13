import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { v1 } from './api/v1';
import { admin } from './api/admin/index';
import { plaza } from './api/admin/plaza';
import {
  getAuthorizationUrl,
  getAuthenticatedUser,
  generateCodeVerifier,
  type OIDCConfig,
} from './auth/oidc';
import {
  createSession,
  createSessionCookie,
  clearSessionCookie,
  generateState,
  generateNonce,
  createStateCookie,
  createNonceCookie,
  createCodeVerifierCookie,
  parseStateCookie,
  parseNonceCookie,
  parseCodeVerifierCookie,
} from './auth/session';
import { getOrCreateUser } from './storage/queries';
import type { Database } from './storage/queries';
import { ApiError } from './core/errors';

// ============================================================================
// App 类型
// ============================================================================

interface AppEnv {
  Variables: {
    db: Database;
    jwtSecret: string;
    executionCtx?: ExecutionContext;
    logFullRequest?: boolean;
  };
}

// ============================================================================
// 创建 App
// ============================================================================

export function createApp(getDb: () => Database, getEnv: () => {
  OIDC_ISSUER: string;
  OIDC_CLIENT_ID: string;
  OIDC_CLIENT_SECRET: string;
  OIDC_REDIRECT_URI: string;
  JWT_SECRET: string;
  FRONTEND_URL?: string;
  LOG_FULL_REQUEST?: string;
}, getExecutionCtx?: () => ExecutionContext | undefined) {
  const app = new Hono<AppEnv>();

  // CORS
  app.use('/*', cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  }));

  // 注入数据库和配置
  app.use('/*', async (c, next) => {
    const db = getDb();
    const env = getEnv();
    c.set('db', db);
    c.set('jwtSecret', env.JWT_SECRET);
    c.set('logFullRequest', env.LOG_FULL_REQUEST === 'true');
    if (getExecutionCtx) {
      c.set('executionCtx', getExecutionCtx());
    }
    await next();
  });

  // 错误处理
  app.onError((err, c) => {
    console.error('Error:', err);

    if (err instanceof ApiError) {
      return c.json(err.toJSON(), err.status as any);
    }

    return c.json({
      error: {
        message: err.message || 'Internal server error',
        type: 'internal_error',
      },
    }, 500);
  });

  // ============================================================================
  // OIDC 认证路由
  // ============================================================================

  // 登录入口
  app.get('/auth/login', async (c) => {
    const env = getEnv();
    const oidcConfig: OIDCConfig = {
      issuer: env.OIDC_ISSUER,
      clientId: env.OIDC_CLIENT_ID,
      clientSecret: env.OIDC_CLIENT_SECRET,
      redirectUri: env.OIDC_REDIRECT_URI,
    };

    const state = generateState();
    const nonce = generateNonce();
    const codeVerifier = generateCodeVerifier();

    const authUrl = await getAuthorizationUrl(oidcConfig, {
      state,
      nonce,
      codeVerifier,
    });

    // 设置 state, nonce, code_verifier cookies
    const headers = new Headers();
    headers.append('Set-Cookie', createStateCookie(state));
    headers.append('Set-Cookie', createNonceCookie(nonce));
    headers.append('Set-Cookie', createCodeVerifierCookie(codeVerifier));
    headers.set('Location', authUrl);

    return new Response(null, {
      status: 302,
      headers,
    });
  });

  // OIDC 回调
  app.get('/auth/callback', async (c) => {
    const env = getEnv();
    const db = c.get('db');
    const frontendUrl = env.FRONTEND_URL || '';

    const code = c.req.query('code');
    const state = c.req.query('state');
    const error = c.req.query('error');

    if (error) {
      return c.redirect(`${frontendUrl}/login?error=${encodeURIComponent(error)}`);
    }

    if (!code) {
      return c.redirect(`${frontendUrl}/login?error=${encodeURIComponent('Missing authorization code')}`);
    }

    // 验证 state
    const cookieHeader = c.req.header('Cookie');
    const savedState = parseStateCookie(cookieHeader);
    if (!savedState || savedState !== state) {
      return c.redirect(`${frontendUrl}/login?error=${encodeURIComponent('Invalid state')}`);
    }

    const savedNonce = parseNonceCookie(cookieHeader);
    const savedCodeVerifier = parseCodeVerifierCookie(cookieHeader);

    if (!savedCodeVerifier) {
      return c.redirect(`${frontendUrl}/login?error=${encodeURIComponent('Missing code verifier')}`);
    }

    const oidcConfig: OIDCConfig = {
      issuer: env.OIDC_ISSUER,
      clientId: env.OIDC_CLIENT_ID,
      clientSecret: env.OIDC_CLIENT_SECRET,
      redirectUri: env.OIDC_REDIRECT_URI,
    };

    try {
      // 获取用户信息
      const userInfo = await getAuthenticatedUser(
        oidcConfig,
        code,
        savedCodeVerifier,
        savedNonce || undefined
      );

      // 获取或创建用户
      const user = await getOrCreateUser(db, userInfo.sub, userInfo.email, userInfo.name);

      // 创建会话
      const token = await createSession(
        { secret: env.JWT_SECRET },
        {
          userId: user.id,
          email: user.email || undefined,
          name: user.name || undefined,
          isAdmin: user.isAdmin || false,
        }
      );

      // 重定向到前端，带上 token
      return c.redirect(`${frontendUrl}/login?token=${token}`);
    } catch (err) {
      console.error('OIDC callback error:', err);
      const errorMsg = err instanceof Error ? err.message : 'Authentication failed';
      return c.redirect(`${frontendUrl}/login?error=${encodeURIComponent(errorMsg)}`);
    }
  });

  // 登出
  app.get('/auth/logout', (c) => {
    const headers = new Headers();
    headers.append('Set-Cookie', clearSessionCookie());
    headers.set('Location', '/login');

    return new Response(null, {
      status: 302,
      headers,
    });
  });

  // ============================================================================
  // API 路由
  // ============================================================================

  // 代理 API
  app.route('/v1', v1);

  // 管理 API
  app.route('/admin', admin);

  // 配置广场 API
  app.route('/plaza', plaza);

  // 健康检查
  app.get('/health', (c) => c.json({ status: 'ok' }));

  return app;
}

export type App = ReturnType<typeof createApp>;
