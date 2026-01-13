import * as jose from 'jose';

// ============================================================================
// Session 配置
// ============================================================================

export interface SessionConfig {
  secret: string;
  expiresIn?: number; // seconds, default 7 days
}

// ============================================================================
// Session Payload
// ============================================================================

export interface SessionPayload {
  userId: number;
  email?: string;
  name?: string;
  isAdmin: boolean;
}

// ============================================================================
// JWT Session
// ============================================================================

export async function createSession(
  config: SessionConfig,
  payload: SessionPayload
): Promise<string> {
  const secret = new TextEncoder().encode(config.secret);
  const expiresIn = config.expiresIn || 7 * 24 * 60 * 60; // 7 days

  const jwt = await new jose.SignJWT({
    userId: payload.userId,
    email: payload.email,
    name: payload.name,
    isAdmin: payload.isAdmin,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${expiresIn}s`)
    .sign(secret);

  return jwt;
}

export async function verifySession(
  config: SessionConfig,
  token: string
): Promise<SessionPayload | null> {
  try {
    const secret = new TextEncoder().encode(config.secret);
    const { payload } = await jose.jwtVerify(token, secret);

    return {
      userId: payload.userId as number,
      email: payload.email as string | undefined,
      name: payload.name as string | undefined,
      isAdmin: payload.isAdmin as boolean,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// Cookie Helpers
// ============================================================================

export function createSessionCookie(
  token: string,
  maxAge: number = 7 * 24 * 60 * 60
): string {
  return `session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearSessionCookie(): string {
  return 'session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
}

export function parseSessionCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;

  const cookies = cookieHeader.split(';').map((c) => c.trim());
  for (const cookie of cookies) {
    const [name, value] = cookie.split('=');
    if (name === 'session') {
      return value;
    }
  }

  return null;
}

// ============================================================================
// State/Nonce/CodeVerifier for OIDC
// ============================================================================

export function generateState(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateNonce(): string {
  return generateState();
}

export function createStateCookie(state: string): string {
  return `oidc_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
}

export function createNonceCookie(nonce: string): string {
  return `oidc_nonce=${nonce}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
}

export function createCodeVerifierCookie(codeVerifier: string): string {
  return `oidc_code_verifier=${codeVerifier}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
}

export function parseStateCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;

  const cookies = cookieHeader.split(';').map((c) => c.trim());
  for (const cookie of cookies) {
    const [name, value] = cookie.split('=');
    if (name === 'oidc_state') {
      return value;
    }
  }

  return null;
}

export function parseNonceCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;

  const cookies = cookieHeader.split(';').map((c) => c.trim());
  for (const cookie of cookies) {
    const [name, value] = cookie.split('=');
    if (name === 'oidc_nonce') {
      return value;
    }
  }

  return null;
}

export function parseCodeVerifierCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;

  const cookies = cookieHeader.split(';').map((c) => c.trim());
  for (const cookie of cookies) {
    const [name, value] = cookie.split('=');
    if (name === 'oidc_code_verifier') {
      return value;
    }
  }

  return null;
}
