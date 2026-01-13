import * as jose from 'jose';

// ============================================================================
// OIDC 配置
// ============================================================================

export interface OIDCConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

// ============================================================================
// OIDC Discovery
// ============================================================================

interface OIDCDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  jwks_uri: string;
}

const discoveryCache = new Map<string, { data: OIDCDiscovery; expires: number }>();

export async function getOIDCDiscovery(issuer: string): Promise<OIDCDiscovery> {
  const cached = discoveryCache.get(issuer);
  if (cached && cached.expires > Date.now()) {
    return cached.data;
  }

  const wellKnownUrl = `${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`;
  const response = await fetch(wellKnownUrl);

  if (!response.ok) {
    throw new Error(`Failed to fetch OIDC discovery: ${response.status}`);
  }

  const data = await response.json() as OIDCDiscovery;

  // Cache for 1 hour
  discoveryCache.set(issuer, {
    data,
    expires: Date.now() + 3600000,
  });

  return data;
}

// ============================================================================
// PKCE Support
// ============================================================================

/**
 * 生成 PKCE code_verifier (43-128 字符的随机字符串)
 */
export function generateCodeVerifier(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return base64UrlEncode(array);
}

/**
 * 生成 PKCE code_challenge (code_verifier 的 SHA256 哈希)
 */
export async function generateCodeChallenge(codeVerifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(codeVerifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

/**
 * Base64 URL 编码 (无填充)
 */
function base64UrlEncode(buffer: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < buffer.length; i++) {
    binary += String.fromCharCode(buffer[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// ============================================================================
// Authorization URL
// ============================================================================

export interface AuthorizationParams {
  state: string;
  nonce: string;
  codeVerifier: string;
}

export async function getAuthorizationUrl(
  config: OIDCConfig,
  params: AuthorizationParams
): Promise<string> {
  const discovery = await getOIDCDiscovery(config.issuer);
  const codeChallenge = await generateCodeChallenge(params.codeVerifier);

  const urlParams = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: params.state,
    nonce: params.nonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  return `${discovery.authorization_endpoint}?${urlParams.toString()}`;
}

// ============================================================================
// Token Exchange
// ============================================================================

interface TokenResponse {
  access_token: string;
  id_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
}

export async function exchangeCode(
  config: OIDCConfig,
  code: string,
  codeVerifier: string
): Promise<TokenResponse> {
  const discovery = await getOIDCDiscovery(config.issuer);

  const body: Record<string, string> = {
    grant_type: 'authorization_code',
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    code,
    code_verifier: codeVerifier,
  };

  // 只有在有 client_secret 时才添加
  if (config.clientSecret) {
    body.client_secret = config.clientSecret;
  }

  // 尝试 JSON 格式（某些 OIDC 服务器需要）
  const response = await fetch(discovery.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Token exchange failed: ${error}`);
  }

  return response.json() as Promise<TokenResponse>;
}

// ============================================================================
// ID Token Verification
// ============================================================================

interface IDTokenClaims {
  iss: string;
  sub: string;
  aud: string | string[];
  exp: number;
  iat: number;
  nonce?: string;
  email?: string;
  name?: string;
  picture?: string;
}

const jwksCache = new Map<string, { jwks: jose.JSONWebKeySet; expires: number }>();

async function getJWKS(jwksUri: string): Promise<jose.JSONWebKeySet> {
  const cached = jwksCache.get(jwksUri);
  if (cached && cached.expires > Date.now()) {
    return cached.jwks;
  }

  const response = await fetch(jwksUri);
  if (!response.ok) {
    throw new Error(`Failed to fetch JWKS: ${response.status}`);
  }

  const jwks = await response.json() as jose.JSONWebKeySet;

  // Cache for 1 hour
  jwksCache.set(jwksUri, {
    jwks,
    expires: Date.now() + 3600000,
  });

  return jwks;
}

export async function verifyIdToken(
  config: OIDCConfig,
  idToken: string,
  nonce?: string
): Promise<IDTokenClaims> {
  const discovery = await getOIDCDiscovery(config.issuer);
  const jwks = await getJWKS(discovery.jwks_uri);

  // Create JWKS from fetched keys
  const JWKS = jose.createLocalJWKSet(jwks);

  // Verify the token
  const { payload } = await jose.jwtVerify(idToken, JWKS, {
    issuer: config.issuer,
    audience: config.clientId,
  });

  const claims = payload as unknown as IDTokenClaims;

  // Verify nonce if provided
  if (nonce && claims.nonce !== nonce) {
    throw new Error('Invalid nonce');
  }

  return claims;
}

// ============================================================================
// User Info
// ============================================================================

export interface UserInfo {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
}

export async function getUserInfo(
  config: OIDCConfig,
  accessToken: string
): Promise<UserInfo> {
  const discovery = await getOIDCDiscovery(config.issuer);

  const response = await fetch(discovery.userinfo_endpoint, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch user info: ${response.status}`);
  }

  return response.json() as Promise<UserInfo>;
}

// ============================================================================
// Helper: Extract user info from ID token or userinfo endpoint
// ============================================================================

export async function getAuthenticatedUser(
  config: OIDCConfig,
  code: string,
  codeVerifier: string,
  nonce?: string
): Promise<UserInfo> {
  const tokens = await exchangeCode(config, code, codeVerifier);
  
  // 检查 id_token 是否存在
  if (!tokens.id_token || typeof tokens.id_token !== 'string') {
    // 如果没有 id_token，直接使用 userinfo endpoint
    if (tokens.access_token) {
      return getUserInfo(config, tokens.access_token);
    }
    throw new Error('No id_token or access_token in response');
  }

  const claims = await verifyIdToken(config, tokens.id_token, nonce);

  // If we have email and name in the ID token, use them
  if (claims.email) {
    return {
      sub: claims.sub,
      email: claims.email,
      name: claims.name,
      picture: claims.picture,
    };
  }

  // Otherwise, fetch from userinfo endpoint
  return getUserInfo(config, tokens.access_token);
}
