// Outgoing email: Resend when RESEND_API_KEY + MAIL_FROM are set, otherwise a development outbox
// (server console + $DATA_DIR/outbox.jsonl). NODE-ONLY.
import { appendFile } from "node:fs/promises";
import path from "node:path";
import type { Mailer } from "@vamos-ui/builder";
import type { SendMail } from "@vamos-ui/react/commerce/server";
import { env } from "./env";

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}

async function devOutbox(m: OutgoingMail) {
  if (env.production()) {
    console.error(`[site] No mail provider configured (RESEND_API_KEY, MAIL_FROM): "${m.subject}" to ${m.to} was not sent.`);
    return;
  }
  console.info(`[site] mail to ${m.to}: ${m.subject}\n${m.text}`);
  await appendFile(path.join(env.dataDir(), "outbox.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...m }) + "\n");
}

export async function sendMail(m: OutgoingMail): Promise<void> {
  const resend = env.resend();
  if (!resend) return devOutbox(m);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resend.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: resend.from, to: m.to, subject: m.subject, text: m.text, ...(m.html ? { html: m.html } : {}), ...(m.replyTo ? { reply_to: m.replyTo } : {}) }),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}`);
}

export const mailer: Mailer = { send: (m) => sendMail(m) };
export const sendStatusMail: SendMail = (m) => sendMail(m);
