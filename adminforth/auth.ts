
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import AdminForth from './index.js';
import { AdminUserAuthorizationResult, AdminUserAuthorizeFunction, AfterSessionCreatedFunction, HttpExtra, IAdminForthAuth, IAdminForthHttpResponse } from './types/Back.js';
import { AdminUser } from './types/Common.js';
import { listify, removedInV4 } from './modules/utils.js';
import { afLogger } from './modules/logger.js';
import { getRequestContext } from './modules/requestContext.js';
import { Address4, Address6 } from 'ip-address';

// Returns true for valid IPs which are not globally reachable (private, loopback, link-local, CGNAT, reserved, etc.)
function isIpPrivate(ip: string | null): boolean {
  if (Address4.isValid(ip)) {
    return !new Address4(ip).isGlobal();
  }
  if (Address6.isValid(ip)) {
    return !new Address6(ip).isGlobal();
  }
  return false;
}

// Node reports IPv4 clients of a dual-stack server as IPv4-mapped IPv6 addresses, e.g. ::ffff:1.2.3.4
function unmapIpv4(ip: string | null): string | null {
  return Address6.isValid(ip) && new Address6(ip).is4() ? new Address6(ip).to4().correctForm() : ip;
}

// Function to generate a password hash using PBKDF2
function calcPasswordHash(password, salt, iterations = 100000, keyLength = 64, digest = 'sha512') {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(password, salt, iterations, keyLength, digest, (err, derivedKey) => {
      if (err) reject(err);
      resolve(derivedKey.toString('hex'));
    });
  });
}

// Function to generate a random salt
function generateSalt(length = 16) {
  return crypto.randomBytes(length).toString('hex');
}

function parseTimeToSeconds(time: string): number {
  const unit = time.slice(-1);
  const value = parseInt(time.slice(0, -1), 10);
  switch (unit) {
    case 's':
      return value;
    case 'm':
      return value * 60;
    case 'h':
      return value * 60 * 60;
    case 'd':
      return value * 60 * 60 * 24;
    default:
      throw new Error(`Invalid time unit: ${unit}`);
  }
}

class AdminForthAuth implements IAdminForthAuth {
  adminforth: AdminForth;

  constructor(adminforth) {
    this.adminforth = adminforth;
  }

  getClientIp(headers: object) {
    const clientIpHeader = this.adminforth.config.auth.clientIpHeader;
    const peerIp = unmapIpv4(getRequestContext()?.remoteAddress ?? null);
    // forwarding headers are written by the client itself unless a proxy on an internal address sent the request
    if (!clientIpHeader && peerIp && !isIpPrivate(peerIp)) {
      return peerIp;
    }

    const headersLower = Object.keys(headers).reduce((acc, key) => {
      acc[key.toLowerCase()] = headers[key];
      return acc;
    }, {});

    let ip: string | null = null;
    if (clientIpHeader) {
      ip = headersLower[clientIpHeader.toLowerCase()];
    } else {
      // proxies append the client address to the end of X-Forwarded-For,
      // everything before it is sent by the client and can be spoofed
      // then fallback to less secure headers
      ip = headersLower['x-forwarded-for']?.split(',').pop().trim() ||
       headersLower['x-real-ip'] || 
       headersLower['x-client-ip'] || 
       headersLower['x-cluster-client-ip'] || 
       headersLower['forwarded'] || 
       headersLower['remote-addr'] || 
       headersLower['client-ip'] || 
       headersLower['client-address'] || 
       headersLower['client'] || 
       headersLower['x-host'] ||
       null;
    }
    if (!(Address4.isValid(ip) || Address6.isValid(ip)) || /[%/]/.test(ip) || isIpPrivate(ip)) {
      // no usable address in the headers, so the client is connected directly
      ip = peerIp;
    }
    if (isIpPrivate(ip)) {
      return null;
    }
    return ip;
  }

  removeAuthCookie(response) {
    const brandSlug = this.adminforth.config.customization.brandNameSlug;
    response.setHeader('Set-Cookie', `adminforth_${brandSlug}_jwt=; Path=${this.adminforth.config.baseUrl || '/'}; HttpOnly; SameSite=Strict; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
  }

  async setAuthCookie({ expireInDuration, response, username, pk, sessionId = crypto.randomUUID(), extra }: {
    expireInDuration?: string,
    response: any,
    username: string,
    pk: string | null,
    sessionId?: string,
    extra?: HttpExtra
  }): Promise<string> {
    const expiresIn: string = expireInDuration || (process.env.ADMINFORTH_AUTH_EXPIRESIN || '24h');
    // might be h,m,d in string
    const expiresInSec = parseTimeToSeconds(expiresIn);

    const token = this.issueJWT({ username, pk, sessionId }, 'auth', expiresInSec);
    const expiresCookieFormat = new Date(Date.now() + expiresInSec * 1000).toUTCString();
    const brandSlug = this.adminforth.config.customization.brandNameSlug;
    // cookie is set before hooks are awaited, so callers which don't await still get it set
    response.setHeader('Set-Cookie', `adminforth_${brandSlug}_jwt=${token}; Path=${this.adminforth.config.baseUrl || '/'}; HttpOnly; SameSite=Strict; Expires=${expiresCookieFormat}`);

    const afterSessionCreated = this.adminforth.config.auth.afterSessionCreated as (AfterSessionCreatedFunction[] | undefined);
    for (const hook of listify(afterSessionCreated)) {
      await hook({ pk, username, sessionId, expiresInSeconds: expiresInSec, adminforth: this.adminforth, extra });
    }

    return sessionId;
  }

  removeCustomCookie({response, name}) {
    const brandSlug = this.adminforth.config.customization.brandNameSlug;
    response.setHeader('Set-Cookie', `adminforth_${brandSlug}_${name}=; Path=${this.adminforth.config.baseUrl || '/'}; HttpOnly; SameSite=Strict; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
  }

  setCustomCookie({ response, payload }: {
    response: any, payload: { name: string, value: string, expirySeconds?: number, httpOnly: boolean, sessionBased?: boolean }
  }) {
    if ('expiry' in payload) {
      throw new Error(removedInV4('setCustomCookie payload "expiry"', 'expirySeconds'));
    }
    const { name, value, httpOnly, expirySeconds = 24 * 60 * 60, sessionBased } = payload; // default 1 day
    const expiryMs = expirySeconds * 1000;
    const brandSlug = this.adminforth.config.customization.brandNameSlug;
    response.setHeader('Set-Cookie', 
      `adminforth_${brandSlug}_${name}=${value}; Path=${this.adminforth.config.baseUrl || '/'};${
        httpOnly ? ' HttpOnly;' : '' 
      }SameSite=Strict;${
        sessionBased ? '' : `Expires=${new Date(Date.now() + expiryMs).toUTCString() }`
      }`
    );
  }

  getCustomCookie({ cookies, name }: {
    cookies: {key: string, value: string}[], name: string
  }): string | null {
    const brandSlug = this.adminforth.config.customization.brandNameSlug;
    return cookies.find((cookie) => cookie.key === `adminforth_${brandSlug}_${name}`)?.value || null;
  }

  getAuthCookie(cookies: {key: string, value: string}[]): string | null {
    const brandSlug = this.adminforth.config.customization.brandNameSlug;
    const jwts = cookies.filter(({ key }) => key === `adminforth_${brandSlug}_jwt`);
    if (jwts.length > 1) {
      afLogger.error('Multiple adminforth_jwt cookies provided');
    }
    return jwts[0]?.value || null;
  }

  async runAdminUserAuthorizeHooks(adminUser: AdminUser, response: IAdminForthHttpResponse, extra: HttpExtra): Promise<{ allowed: boolean, error?: string }> {
    const adminUserAuthorize = this.adminforth.config.auth.adminUserAuthorize as (AdminUserAuthorizeFunction[] | undefined);

    for (const hook of listify(adminUserAuthorize)) {
      const resp = await hook({
        adminUser,
        adminforth: this.adminforth,
        extra,
      });
      if (resp?.allowed === false || resp?.error) {
        return { allowed: resp?.allowed, error: resp?.error };
      }
    }
    return { allowed: true };
  }

  async authorizeByCookies({ cookies, response, extra }: {
    cookies: {key: string, value: string}[],
    response: IAdminForthHttpResponse,
    extra: HttpExtra,
  }): Promise<AdminUserAuthorizationResult> {
    const jwt = this.getAuthCookie(cookies);
    if (!jwt) {
      return { status: 'noToken' };
    }

    let adminUser: AdminUser | null;
    try {
      adminUser = await this.verify(jwt, 'auth') as AdminUser | null;
    } catch (error) {
      return { status: 'verifyFailed', error };
    }
    if (!adminUser) {
      return { status: 'invalidToken' };
    }

    let hooksResult: { allowed: boolean, error?: string };
    try {
      hooksResult = await this.runAdminUserAuthorizeHooks(adminUser, response, extra);
    } catch (error) {
      return { status: 'verifyFailed', error };
    }
    const { allowed, error } = hooksResult;
    if (!allowed) {
      return { status: 'notAllowed', error };
    }
    return { status: 'ok', adminUser };
  }

  issueJWT(payload: Object, type: string, expiresIn: string | number = '24h'): string {
    // read ADMINFORH_SECRET from environment if not drop error
    const secret = process.env.ADMINFORTH_SECRET;
    if (!secret) {
      throw new Error('ADMINFORTH_SECRET environment not set');
    }

    // issue JWT token
    return jwt.sign({...payload, t: type}, secret, { expiresIn });
  }

  async verify(jwtToken: string, mustHaveType: string, decodeUser: boolean | undefined = true): Promise<Object> {
    // read ADMINFORH_SECRET from environment if not drop error
    const secret = process.env.ADMINFORTH_SECRET;
    if (!secret) {
      throw new Error('ADMINFORTH_SECRET environment not set');
    }
    let decoded;
    try {
      // verify JWT token
      decoded = jwt.verify(jwtToken, secret);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        afLogger.info(`Token expired: ${err.message}`);
      } else  if (err.name === 'JsonWebTokenError') {
        afLogger.info(`Token error: ${err.message}, JWT secret changed?`);
      } else {
        afLogger.error(`Failed to verify JWT token: ${err}`);
      }
      return null;
    }
    const { pk, t } = decoded;
    if (t !== mustHaveType) {
      afLogger.error(`Invalid token type during verification: ${t}, must be ${mustHaveType}`);
      return null;
    }
    if (decodeUser !== false) {
      const dbUser = await this.adminforth.getUserByPk(pk);
      if (!dbUser) {
        afLogger.error(`User with pk ${pk} not found in database`);
        // will logout user which was deleted
        return null;
      }
      decoded.dbUser = dbUser;
      decoded.username = dbUser[this.adminforth.config.auth.usernameField]?.toString() || decoded.username;
    }
    
    return decoded;
  }

  static async generatePasswordHash(password) {
    const salt = generateSalt();
    const hashedPassword = await calcPasswordHash(password, salt);
    return `${salt}:${hashedPassword}`;
  }

  static async verifyPassword(password, hashedPassword) {
    const [salt, hash] = (hashedPassword || ':').split(':');
    const newHash = await calcPasswordHash(password, salt);
    return newHash === hash;
  }


}

export default AdminForthAuth;