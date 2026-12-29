import { timingSafeEqual } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";

export const cookieName = "__Host-molly";
export function localAccess() {
  return (
    !process.env.VERCEL &&
    !process.env.MOLLY_OWNER_EMAIL &&
    (process.env.NODE_ENV === "development" || process.env.MOLLY_LOCAL === "1")
  );
}

function credentials() {
  const email = process.env.MOLLY_OWNER_EMAIL?.trim().toLowerCase();
  const secret = process.env.MOLLY_SESSION_SECRET;
  if (!email || !secret || secret.length < 32) return;
  return { email, key: Buffer.from(secret) };
}

export async function signIn(email: string, password: string) {
  const account = credentials();
  const expected = process.env.MOLLY_OWNER_PASSWORD;
  if (!account || !expected || expected.length < 24 || email.trim().toLowerCase() !== account.email) return;
  const candidate = Buffer.from(password);
  if (candidate.length !== Buffer.byteLength(expected) || !timingSafeEqual(candidate, Buffer.from(expected)))
    return;
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(account.email)
    .setIssuedAt()
    .setAudience("molly")
    .setExpirationTime("12h")
    .sign(account.key);
}

export async function isOwner(headers: Pick<Headers, "get">) {
  if (localAccess()) return true;
  const account = credentials();
  const session = headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((c) => c.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
  if (!session || !account) return false;
  try {
    const { payload } = await jwtVerify(session, account.key, { audience: "molly", algorithms: ["HS256"] });
    return payload.sub === account.email;
  } catch {
    return false;
  }
}

// Next can normalize loopback addresses in Request.url. Keep the browser's
// actual host and port when checking a form submission.
export function sameOrigin(request: Request) {
  const host = request.headers.get("host");
  return !!host && request.headers.get("origin") === new URL(request.url).protocol + "//" + host;
}
