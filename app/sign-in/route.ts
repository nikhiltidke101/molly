import { NextResponse } from "next/server";
import { sameOrigin, cookieName, signIn } from "../../lib/session";

function form(failed = false) {
  return new Response(
    `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in · Molly</title>
<style>body{font:15px system-ui;color:#242229;background:#f8f7f5;display:grid;min-height:95vh;place-items:center}form{border:1px solid #e7e4dc;border-radius:18px;background:white;padding:30px;width:min(78vw,320px);display:grid;gap:14px}input,button{box-sizing:border-box;width:100%;font:inherit;border:1px solid #dedbd5;border-radius:9px;padding:10px;margin-top:5px}button{color:white;background:#23222a;cursor:pointer}h1{margin:0}p{color:#993421}</style>
<form method="post"><h1>Molly</h1>Sign in to your private workspace.
<label>Email<input type="email" name="email" required autocomplete="username"></label>
<label>Password<input type="password" name="password" required autocomplete="current-password"></label>
${failed ? '<p role="alert">Unable to sign in. Check your credentials.</p>' : ""}
<button>Sign in</button></form></html>`,
    {
      status: failed ? 401 : 200,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    },
  );
}
export function GET() {
  return form();
}
export async function POST(request: Request) {
  if (!sameOrigin(request)) return form(true);
  const fields = await request.formData();
  const session = await signIn(String(fields.get("email")), String(fields.get("password")));
  if (!session) return form(true);
  const res = new NextResponse(null, { status: 303, headers: { location: "/" } });
  res.cookies.set(cookieName, session, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 43200,
  });
  return res;
}
