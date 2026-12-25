/* Small helpers shared by the server files: responses, input checks, hashes. */
import type { Problem } from "../src/problems";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  // Set in Cloudflare (Settings > Variables and Secrets), never in the code.
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_API?: string; // tests only: a stand-in for api.telegram.org
}

/* ---------- responses ---------- */

export class Fail extends Error {
  constructor(
    public status: number,
    public problem: Problem,
    public extra: Record<string, unknown> = {},
  ) {
    super(problem);
  }
}
export const fail = (status: number, problem: Problem, extra = {}) => {
  throw new Fail(status, problem, extra);
};
export function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}

/* ---------- input checks ---------- */

export const isInt = (v: unknown): v is number => Number.isSafeInteger(v);
export const isNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e7;
export const isDay = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
export function text(v: unknown, max = 200, required = false): string {
  if (v === undefined || v === null) v = "";
  if (typeof v !== "string" || v.length > max) fail(400, "invalid");
  const s = (v as string).trim();
  if (required && !s) fail(400, "invalid");
  return s;
}
export const oneOf = <T extends string>(v: unknown, list: readonly T[]): T =>
  list.includes(v as T) ? (v as T) : fail(400, "invalid");

export async function body(req: Request): Promise<Record<string, any>> {
  // Only JSON is accepted, so a plain HTML form on another site cannot post.
  if (!req.headers.get("Content-Type")?.startsWith("application/json"))
    fail(415, "invalid");
  try {
    const data = await req.json();
    if (data && typeof data === "object" && !Array.isArray(data))
      return data as Record<string, any>;
  } catch {
    /* fall through */
  }
  return fail(400, "invalid");
}

/* ---------- hashes ---------- */

export const hex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
export const sha256 = async (s: string) =>
  hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
export function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
