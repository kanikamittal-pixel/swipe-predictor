// Password gate for the dashboard + API. Off when ADMIN_PASSWORD is unset (local use);
// set it before deploying. The cookie holds an HMAC of the password, never the password itself.

export const SESSION_COOKIE = "sp_session";

async function hmac(secret: string, msg: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return Buffer.from(sig).toString("hex");
}

export const authEnabled = () => !!process.env.ADMIN_PASSWORD;

export const sessionToken = () => hmac(process.env.ADMIN_PASSWORD ?? "", "swipe-predictor-admin-v1");

/** Constant-time check of a submitted password (compares HMACs, so lengths always match). */
export async function passwordMatches(input: string): Promise<boolean> {
  const pw = process.env.ADMIN_PASSWORD ?? "";
  const [a, b] = await Promise.all([hmac("pw-check", input), hmac("pw-check", pw)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return !!pw && diff === 0;
}
