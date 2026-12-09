import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { readFile, stat, rename, writeFile, unlink } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { isIP } from "node:net";
import { resolve } from "node:path";

export const SESSION_COOKIE = "staiano_session";
export const SESSION_SECONDS = 8 * 60 * 60;

export interface RevokedSession {
  hash: string;
  exp: number;
}

export interface AccessConfig {
  version: 1;
  salt: string;
  passwordHash: string;
  sessionSecret: string;
  users?: AccessUser[];
  // SEC-AU-7: hash SHA-256 dei nonce revocati al logout (default: assente/vuoto).
  revokedSessions?: RevokedSession[];
}

export interface AccessUser {
  username: string;
  displayName: string;
  role: "admin" | "operator";
  salt: string;
  passwordHash: string;
  revision: number;
  disabled: boolean;
  mustChangePassword: boolean;
}

export type SessionUser = Pick<
  AccessUser,
  "username" | "displayName" | "role" | "revision" | "mustChangePassword"
>;
export type ManagedUser = SessionUser & { disabled: boolean };

export class AccountManagementError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
  }
}

export function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

export function validUsers(users: unknown): users is AccessUser[] {
  if (!Array.isArray(users) || !users.length || users.length > 100)
    return false;
  const names = new Set<string>();
  for (const user of users) {
    if (
      !user ||
      typeof user.username !== "string" ||
      !/^[a-z0-9][a-z0-9._-]{1,39}$/.test(user.username) ||
      names.has(user.username) ||
      typeof user.displayName !== "string" ||
      !user.displayName ||
      user.displayName.length > 80 ||
      !["admin", "operator"].includes(user.role) ||
      !/^[a-f0-9]{64}$/.test(user.salt) ||
      !/^[a-f0-9]{128}$/.test(user.passwordHash) ||
      !Number.isSafeInteger(user.revision) ||
      user.revision < 1 ||
      typeof user.disabled !== "boolean" ||
      typeof user.mustChangePassword !== "boolean"
    )
      return false;
    names.add(user.username);
  }
  return users.some((user) => user.role === "admin" && !user.disabled);
}

export class AccessConfigurationError extends Error {
  constructor() {
    super(
      "Accesso non configurato. Eseguire node scripts/configure-access.mjs sul server.",
    );
  }
}

let cached:
  | { path: string; modified: number; size: number; config: AccessConfig }
  | undefined;

export async function getAccessConfig(): Promise<AccessConfig> {
  const file = resolve(
    /* turbopackIgnore: true */
    process.env.AUTH_FILE ||
      resolve(
        /* turbopackIgnore: true */ process.cwd(),
        ".cache/app-auth.json",
      ),
  );
  try {
    // Credentials are runtime-private files, never build/deployment dependencies.
    const info = await stat(/* turbopackIgnore: true */ file);
    if (
      cached?.path === file &&
      cached.modified === info.mtimeMs &&
      cached.size === info.size
    ) {
      return cached.config;
    }
    const config = JSON.parse(
      await readFile(/* turbopackIgnore: true */ file, "utf8"),
    ) as AccessConfig;
    if (
      config.version !== 1 ||
      !/^[a-f0-9]{64}$/.test(config.salt) ||
      !/^[a-f0-9]{128}$/.test(config.passwordHash) ||
      !/^[a-f0-9]{64}$/.test(config.sessionSecret) ||
      (config.users !== undefined && !validUsers(config.users)) ||
      (config.revokedSessions !== undefined &&
        (!Array.isArray(config.revokedSessions) ||
          config.revokedSessions.length > 1000 ||
          config.revokedSessions.some(
            (entry) =>
              !entry ||
              !/^[a-f0-9]{64}$/.test(entry.hash) ||
              !Number.isSafeInteger(entry.exp) ||
              entry.exp < 1,
          )))
    ) {
      throw new AccessConfigurationError();
    }
    cached = { path: file, modified: info.mtimeMs, size: info.size, config };
    return config;
  } catch {
    cached = undefined;
    throw new AccessConfigurationError();
  }
}

export async function verifyPassword(
  password: string,
  config: Pick<AccessConfig, "salt" | "passwordHash">,
): Promise<boolean> {
  if (!password || Buffer.byteLength(password, "utf8") > 1024) return false;
  const derived = await new Promise<Buffer>((accept, reject) => {
    scrypt(
      password,
      Buffer.from(config.salt, "hex"),
      64,
      { N: 16384, r: 8, p: 1 },
      (error, key) => {
        if (error) reject(error);
        else accept(key);
      },
    );
  });
  return timingSafeEqual(derived, Buffer.from(config.passwordHash, "hex"));
}

export function createSession(
  config: AccessConfig,
  now = Date.now(),
  user?: SessionUser,
): string {
  return signSession(config, now, user, randomBytes(24).toString("base64url"));
}

function signSession(
  config: AccessConfig,
  now: number,
  user: SessionUser | undefined,
  nonce: string,
): string {
  const identity =
    user ||
    config.users?.find(
      (candidate) => candidate.username === "admin" && !candidate.disabled,
    );
  if (config.users && !identity) throw new Error("Account non disponibile.");
  const payload = identity
    ? `v2.${Buffer.from(JSON.stringify({ exp: Math.floor(now / 1000) + SESSION_SECONDS, sub: identity.username, role: identity.role, rev: identity.revision, nonce })).toString("base64url")}`
    : `${Math.floor(now / 1000) + SESSION_SECONDS}.${nonce}`;
  const signature = createHmac(
    "sha256",
    Buffer.from(config.sessionSecret, "hex"),
  )
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export function verifySession(
  value: string | undefined,
  config: AccessConfig,
  now = Date.now(),
): boolean {
  return getSessionUser(value, config, now) !== null;
}

// SEC-AU-7: denylist nonce (hash) scritta al logout; in memoria + persistita.
const MAX_REVOKED_SESSIONS = 1000;
const revokedInMemory = new Map<string, number>();

function sessionNonce(
  value: string,
): { hash: string; nonce: string; exp: number } | null {
  const parts = value.split(".");
  try {
    if (parts.length === 3 && parts[0] === "v2") {
      const claims = JSON.parse(
        Buffer.from(parts[1], "base64url").toString("utf8"),
      );
      if (!/^[\w-]{32}$/.test(claims.nonce) || !Number.isSafeInteger(claims.exp))
        return null;
      return {
        hash: createHash("sha256").update(claims.nonce).digest("hex"),
        nonce: claims.nonce,
        exp: claims.exp,
      };
    }
    if (
      parts.length === 3 &&
      /^\d{10}$/.test(parts[0]) &&
      /^[\w-]{32}$/.test(parts[1])
    )
      return {
        hash: createHash("sha256").update(parts[1]).digest("hex"),
        nonce: parts[1],
        exp: Number(parts[0]),
      };
  } catch {
    return null;
  }
  return null;
}

function isRevokedSession(
  value: string,
  config: AccessConfig,
  now: number,
): boolean {
  const parsed = sessionNonce(value);
  if (!parsed) return false;
  const seconds = Math.floor(now / 1000);
  const inMemory = revokedInMemory.get(parsed.hash);
  if (inMemory !== undefined && inMemory > seconds) return true;
  return (config.revokedSessions ?? []).some(
    (entry) => entry.hash === parsed.hash && entry.exp > seconds,
  );
}

/** Revoca la sessione (logout): denylist in memoria sempre, persistenza best-effort. */
export async function revokeSessionToken(
  value: string | undefined,
): Promise<void> {
  if (!value) return;
  const parsed = sessionNonce(value);
  if (!parsed) return;
  const seconds = Math.floor(Date.now() / 1000);
  // Un rinnovo parallelo può avere una scadenza successiva al token di logout.
  const revokedUntil = Math.max(parsed.exp, seconds + SESSION_SECONDS);
  for (const [hash, exp] of revokedInMemory)
    if (exp <= seconds) revokedInMemory.delete(hash);
  revokedInMemory.set(parsed.hash, revokedUntil);
  while (revokedInMemory.size > MAX_REVOKED_SESSIONS) {
    const oldest = revokedInMemory.keys().next().value;
    if (oldest === undefined) break;
    revokedInMemory.delete(oldest);
  }
  try {
    await updateAccounts(async () => {
      const config = await getAccessConfig();
      const nowSeconds = Math.floor(Date.now() / 1000);
      const kept = (config.revokedSessions ?? []).filter(
        (entry) => entry.exp > nowSeconds && entry.hash !== parsed.hash,
      );
      kept.push({ hash: parsed.hash, exp: revokedUntil });
      await writeAccessConfig({
        ...config,
        revokedSessions: kept.slice(-MAX_REVOKED_SESSIONS),
      });
    });
  } catch {
    // Best-effort: resta valida la denylist in memoria di questo processo.
  }
}

export function getSessionUser(
  value: string | undefined,
  config: AccessConfig,
  now = Date.now(),
): SessionUser | null {
  if (!value || value.length > 512) return null;
  const parts = value.split(".");
  if (
    parts.length === 3 &&
    parts[0] === "v2" &&
    /^[\w-]+$/.test(parts[1]) &&
    /^[\w-]{43}$/.test(parts[2])
  ) {
    const expected = createHmac(
      "sha256",
      Buffer.from(config.sessionSecret, "hex"),
    )
      .update(`${parts[0]}.${parts[1]}`)
      .digest();
    const signature = Buffer.from(parts[2], "base64url");
    if (
      signature.length !== expected.length ||
      !timingSafeEqual(signature, expected)
    )
      return null;
    try {
      const claims = JSON.parse(
        Buffer.from(parts[1], "base64url").toString("utf8"),
      );
      const seconds = Math.floor(now / 1000);
      if (
        !Number.isSafeInteger(claims.exp) ||
        claims.exp <= seconds ||
        claims.exp > seconds + SESSION_SECONDS ||
        !/^[\w-]{32}$/.test(claims.nonce)
      )
        return null;
      if (isRevokedSession(value, config, now)) return null;
      const user = config.users?.find(
        (candidate) =>
          candidate.username === claims.sub &&
          !candidate.disabled &&
          candidate.revision === claims.rev &&
          candidate.role === claims.role,
      );
      return user ? publicUser(user) : null;
    } catch {
      return null;
    }
  }
  // Single-password sessions stop being valid once named accounts are enabled.
  if (config.users) return null;
  if (
    parts.length !== 3 ||
    !/^\d{10}$/.test(parts[0]) ||
    !/^[\w-]{32}$/.test(parts[1]) ||
    !/^[\w-]{43}$/.test(parts[2])
  )
    return null;
  const expires = Number(parts[0]);
  const seconds = Math.floor(now / 1000);
  if (expires <= seconds || expires > seconds + SESSION_SECONDS) return null;
  const expected = createHmac(
    "sha256",
    Buffer.from(config.sessionSecret, "hex"),
  )
    .update(`${parts[0]}.${parts[1]}`)
    .digest();
  const signature = Buffer.from(parts[2], "base64url");
  if (isRevokedSession(value, config, now)) return null;
  return signature.length === expected.length &&
    timingSafeEqual(signature, expected)
    ? {
        username: "admin",
        displayName: "Ivan",
        role: "admin",
        revision: 1,
        mustChangePassword: false,
      }
    : null;
}

// Riverifica la firma con getSessionUser: il rinnovo usa solo identità già validate.
export function renewedSessionToken(
  value: string,
  config: AccessConfig,
  now = Date.now(),
): string | null {
  const user = getSessionUser(value, config, now);
  if (!user) return null;
  const parsed = sessionNonce(value);
  if (!parsed) return null;
  if (parsed.exp - Math.floor(now / 1000) >= SESSION_SECONDS / 2) return null;
  // Ogni rinnovo appartiene alla stessa sessione e conserva il suo nonce:
  // revocare qualsiasi token della famiglia invalida anche gli altri.
  return signSession(config, now, config.users ? user : undefined, parsed.nonce);
}

export function publicUser(user: AccessUser): SessionUser {
  return {
    username: user.username,
    displayName: user.username === "admin" ? "Ivan" : user.displayName,
    role: user.role,
    revision: user.revision,
    mustChangePassword: user.mustChangePassword,
  };
}

export async function authenticateUser(
  username: string,
  password: string,
  config: AccessConfig,
): Promise<SessionUser | null> {
  const normalized = normalizeUsername(username);
  if (!config.users)
    return (!normalized || normalized === "admin") &&
      (await verifyLoginPassword(password, config))
      ? {
          username: "admin",
          displayName: "Ivan",
          role: "admin",
          revision: 1,
          mustChangePassword: false,
        }
      : null;
  const user = config.users.find(
    (candidate) => candidate.username === normalized,
  );
  // Perform the same password work for unknown/disabled users to avoid account enumeration.
  const correct = await verifyLoginPassword(password, user || config);
  return correct && user && !user.disabled ? publicUser(user) : null;
}

const accountWriteState = globalThis as typeof globalThis & {
  staianoAccountWrite?: Promise<void>;
};

// ponytail: one server process owns the file; use a transactional store if
// several app processes must mutate the same account file concurrently.
function updateAccounts(operation: () => Promise<void>) {
  const result = (
    accountWriteState.staianoAccountWrite ?? Promise.resolve()
  ).then(operation);
  accountWriteState.staianoAccountWrite = result.catch(() => undefined);
  return result;
}

async function writeAccessConfig(nextConfig: AccessConfig) {
  const file = resolve(
    /* turbopackIgnore: true */
    process.env.AUTH_FILE ||
      resolve(
        /* turbopackIgnore: true */ process.cwd(),
        ".cache/app-auth.json",
      ),
  );
  const temporary = `${file}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await writeFile(
      /* turbopackIgnore: true */ temporary,
      `${JSON.stringify(nextConfig)}\n`,
      {
        flag: "wx",
        mode: 0o600,
      },
    );
    if (process.platform === "win32") {
      const output = execFileSync(
        `${process.env.SystemRoot ?? "C:/Windows"}/System32/whoami.exe`,
        ["/user", "/fo", "csv", "/nh"],
        { encoding: "utf8", windowsHide: true },
      );
      const sid = output.match(/S-1-\d+(?:-\d+)+/)?.[0];
      if (!sid) throw new Error("permissions");
      execFileSync(
        "icacls.exe",
        [
          temporary,
          "/inheritance:r",
          "/grant:r",
          `*${sid}:(F)`,
          "*S-1-5-18:(F)",
          "*S-1-5-32-544:(F)",
        ],
        { stdio: "ignore", windowsHide: true },
      );
    }
    await rename(
      /* turbopackIgnore: true */ temporary,
      /* turbopackIgnore: true */ file,
    );
    cached = undefined;
  } finally {
    await unlink(/* turbopackIgnore: true */ temporary).catch(() => undefined);
  }
}

function accountUsers(config: AccessConfig): AccessUser[] {
  return (
    config.users ?? [
      {
        username: "admin",
        displayName: "Ivan",
        role: "admin",
        salt: config.salt,
        passwordHash: config.passwordHash,
        revision: 1,
        disabled: false,
        mustChangePassword: false,
      },
    ]
  );
}

export function managedUsers(config: AccessConfig): ManagedUser[] {
  return accountUsers(config).map((user) => ({
    ...publicUser(user),
    disabled: user.disabled,
  }));
}

async function passwordCredentials(password: string) {
  if (
    password.length < 12 ||
    password.length > 256 ||
    /[\x00-\x1f\x7f]/.test(password)
  )
    throw new AccountManagementError(
      "Scegli una password fra 12 e 256 caratteri.",
    );
  const salt = randomBytes(32).toString("hex");
  const passwordHash = await new Promise<string>((accept, reject) =>
    scrypt(
      password,
      Buffer.from(salt, "hex"),
      64,
      { N: 16384, r: 8, p: 1 },
      (error, key) => (error ? reject(error) : accept(key.toString("hex"))),
    ),
  );
  return { salt, passwordHash };
}

/** Only an active administrator can create accounts or reset another password. */
export async function manageUser(
  session: SessionUser,
  action: "create" | "reset" | "disable" | "enable",
  input: { username: string; displayName?: string; password?: string },
): Promise<ManagedUser> {
  const username = normalizeUsername(input.username);
  if (!/^[a-z0-9][a-z0-9._-]{1,39}$/.test(username))
    throw new AccountManagementError(
      "Nome utente: 2–40 caratteri, lettere minuscole, numeri, punto, trattino o underscore.",
    );
  const displayName = input.displayName?.trim() ?? "";
  if (
    action === "create" &&
    (!displayName ||
      displayName.length > 80 ||
      /[\x00-\x1f\x7f]/.test(displayName))
  )
    throw new AccountManagementError(
      "Inserisci un nome visualizzato fra 1 e 80 caratteri.",
    );
  let updated!: ManagedUser;
  await updateAccounts(async () => {
    const config = await getAccessConfig(),
      users = accountUsers(config);
    const actor = users.find(
      (u) =>
        u.username === session.username &&
        u.revision === session.revision &&
        !u.disabled,
    );
    if (
      !actor ||
      session.role !== "admin" ||
      actor.role !== "admin" ||
      actor.mustChangePassword
    )
      throw new AccountManagementError(
        "Operazione riservata all’amministratore attivo.",
        403,
      );
    const existing = users.find((u) => u.username === username);
    if (action === "create" && existing)
      throw new AccountManagementError("Nome utente già presente.", 409);
    if (action === "create" && users.length >= 100)
      throw new AccountManagementError("Limite di 100 utenti raggiunto.");
    if (action !== "create" && !existing)
      throw new AccountManagementError("Utente non trovato.", 404);
    if (action !== "create" && username === actor.username)
      throw new AccountManagementError(
        action === "reset"
          ? "Per la tua password usa il cambio password personale."
          : "Non puoi modificare lo stato del tuo account.",
      );
    let nextUser: AccessUser;
    if (action === "disable" || action === "enable") {
      // La revisione cambia: le sessioni già emesse per l'utente smettono di valere.
      nextUser = {
        ...existing!,
        disabled: action === "disable",
        revision: existing!.revision + 1,
      };
    } else {
      const credentials = await passwordCredentials(input.password ?? "");
      nextUser =
        action === "create"
          ? {
              username,
              displayName,
              role: "operator",
              ...credentials,
              revision: 1,
              disabled: false,
              mustChangePassword: true,
            }
          : {
              ...existing!,
              ...credentials,
              revision: existing!.revision + 1,
              mustChangePassword: true,
            };
    }
    const nextUsers =
      action === "create"
        ? [...users, nextUser]
        : users.map((u) => (u.username === username ? nextUser : u));
    const nextConfig: AccessConfig = { ...config, users: nextUsers };
    if (username === "admin") {
      nextConfig.salt = nextUser.salt;
      nextConfig.passwordHash = nextUser.passwordHash;
    }
    await writeAccessConfig(nextConfig);
    updated = { ...publicUser(nextUser), disabled: nextUser.disabled };
  });
  return updated;
}

/** Serialize changes and re-read the current revision before replacing private credentials. */
export async function changeUserPassword(
  session: SessionUser,
  password: string,
): Promise<SessionUser> {
  if (
    password.length < 12 ||
    password.length > 256 ||
    /[\x00-\x1f\x7f]/.test(password)
  )
    throw new Error("Scegli una password fra 12 e 256 caratteri.");
  let updated!: SessionUser;
  const operation = updateAccounts(async () => {
    const config = await getAccessConfig();
    const users = accountUsers(config);
    const user = users.find(
      (candidate) =>
        candidate.username === session.username &&
        candidate.revision === session.revision &&
        !candidate.disabled,
    );
    if (!user) throw new Error("Sessione scaduta.");
    if (await verifyPassword(password, user))
      throw new Error(
        "La nuova password deve essere diversa da quella attuale.",
      );
    const { salt, passwordHash } = await passwordCredentials(password);
    const nextUser = {
      ...user,
      salt,
      passwordHash,
      revision: user.revision + 1,
      mustChangePassword: false,
    };
    const nextConfig = {
      ...config,
      users: users.map((candidate) =>
        candidate.username === user.username ? nextUser : candidate,
      ),
    };
    if (user.username === "admin") {
      nextConfig.salt = salt;
      nextConfig.passwordHash = passwordHash;
    }
    await writeAccessConfig(nextConfig);
    updated = publicUser(nextUser);
  });
  await operation;
  return updated;
}

export function safeReturnPath(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\r\n]/.test(value)
  )
    return "/";
  try {
    const url = new URL(value, "http://local.invalid");
    if (
      url.origin !== "http://local.invalid" ||
      url.pathname.startsWith("//") ||
      url.pathname === "/accedi" ||
      url.pathname.startsWith("/api/auth/")
    )
      return "/";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/";
  }
}

// SEC-AU-10/API-3: l'origine attesa non si ricava dal solo Host (tautologia
// in DNS-rebinding): solo loopback e host canonico sono ammessi.
const ALLOWED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
  "hvac.internal.staianopoint.com",
]);

/** Hostname in forma canonica: minuscolo, senza punto finale (la porta resta). */
function normalizeHost(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.startsWith("[")) return trimmed;
  const colon = trimmed.lastIndexOf(":");
  const hasPort = colon > 0 && /^\d+$/.test(trimmed.slice(colon + 1));
  const name = hasPort ? trimmed.slice(0, colon) : trimmed;
  const port = hasPort ? trimmed.slice(colon) : "";
  return `${name.replace(/\.$/, "")}${port}`;
}

export function requestOrigin(request: Request): string | null {
  const host = normalizeHost(
    request.headers.get("host") || new URL(request.url).host,
  );
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (forwardedHost && normalizeHost(forwardedHost) !== host) return null;
  const forwardedProtocol = request.headers.get("x-forwarded-proto");
  const protocol =
    forwardedProtocol || new URL(request.url).protocol.slice(0, -1);
  if (protocol !== "http" && protocol !== "https") return null;
  try {
    const parsed = new URL(`${protocol}://${host}`);
    if (
      parsed.host !== host ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== "/" ||
      !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase().replace(/\.$/, ""))
    )
      return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isSameOrigin(request: Request): boolean {
  const expected = requestOrigin(request);
  const origin = request.headers.get("origin");
  return expected !== null && origin !== null && origin === expected;
}

export function cookieOptions(request: Request) {
  return {
    httpOnly: true,
    secure: requestOrigin(request)?.startsWith("https://") ?? false,
    sameSite: "strict" as const,
    path: "/",
    maxAge: SESSION_SECONDS,
  };
}

const attempts = new Map<string, { count: number; until: number }>();
const passwordAttempts = new Map<string, { count: number; until: number }>();
const accountAttempts = new Map<string, { count: number; until: number }>();
const ATTEMPT_WINDOW = 15 * 60 * 1000;
const ACCOUNT_ATTEMPT_WINDOW = 60 * 1000;
let activeVerifications = 0;

function clientAddress(request: Request): string {
  const origin = requestOrigin(request);
  const hostname = origin ? new URL(origin).hostname.toLowerCase() : "";
  if (
    hostname === "localhost" ||
    hostname === "[::1]" ||
    (isIP(hostname) === 4 && hostname.startsWith("127."))
  )
    return "local";
  // Caddy discards untrusted forwarded headers and appends its direct peer.
  const address =
    request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";
  const version = isIP(address);
  if (version === 4) return address;
  if (version === 6 && !address.includes("%"))
    return new URL(`http://[${address}]/`).hostname;
  return "local";
}

export function takeLoginAttempt(
  request: Request,
  now = Date.now(),
  username?: string,
): number {
  const entries = username === undefined ? attempts : passwordAttempts;
  const key = username === undefined ? clientAddress(request) : username;
  for (const [entryKey, value] of entries)
    if (value.until <= now) entries.delete(entryKey);
  const entry = entries.get(key);
  if (entry && entry.count >= 5)
    return Math.ceil((entry.until - now) / 1000);
  if (activeVerifications >= 2) return 2;
  if (!entry && entries.size >= 1000) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  entries.set(key, {
    count: (entry?.count ?? 0) + 1,
    until: entry?.until ?? now + ATTEMPT_WINDOW,
  });
  return 0;
}

function loginAccountKey(username: string, config: AccessConfig): string {
  const normalized = normalizeUsername(username);
  if (!config.users)
    return normalized === "" || normalized === "admin" ? "user:admin" : "unknown";
  return config.users.some((user) => user.username === normalized)
    ? `user:${normalized}`
    : "unknown";
}

/** Limits attempts for each configured account independently of forwarded IPs. */
export function takeLoginAccountAttempt(
  username: string,
  config: AccessConfig,
  now = Date.now(),
): number {
  for (const [key, value] of accountAttempts)
    if (value.until <= now) accountAttempts.delete(key);
  const key = loginAccountKey(username, config);
  const entry = accountAttempts.get(key);
  if (entry && entry.count >= 15)
    return Math.ceil((entry.until - now) / 1000);
  accountAttempts.set(key, {
    count: (entry?.count ?? 0) + 1,
    until: entry?.until ?? now + ACCOUNT_ATTEMPT_WINDOW,
  });
  return 0;
}

export function clearLoginAccountAttempts(username: string, config: AccessConfig) {
  accountAttempts.delete(loginAccountKey(username, config));
}

export async function verifyLoginPassword(
  password: string,
  config: Pick<AccessConfig, "salt" | "passwordHash">,
) {
  activeVerifications += 1;
  try {
    return await verifyPassword(password, config);
  } finally {
    activeVerifications -= 1;
  }
}

export function clearLoginAttempts(request: Request, username?: string) {
  if (username === undefined) attempts.delete(clientAddress(request));
  else passwordAttempts.delete(username);
}

/**
 * Bucket di rate-limit per cliente (recupero licenza pre-login): la chiave è
 * `bucket|clientAddress` nello stesso registro dei tentativi password, così
 * cinque tentativi anonimi da un indirizzo non bloccano gli altri e il
 * contatore non interferisce con il limiter di login per username.
 */
export function takeBucketAttempt(
  request: Request,
  bucket: string,
  now = Date.now(),
): number {
  return takeLoginAttempt(request, now, `${bucket}|${clientAddress(request)}`);
}

export function clearBucketAttempts(request: Request, bucket: string) {
  passwordAttempts.delete(`${bucket}|${clientAddress(request)}`);
}
