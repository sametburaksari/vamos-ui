"use client";
// Screens without a session: first-run setup, sign in, forgot / reset password, accept invite.

import * as React from "react";
import { Alert, Button, Card, CardBody, Field, Input, NativeSelect } from "@vamos-ui/react";
import { useAdmin, fieldIssues } from "../context";
import { ADMIN_LOCALES } from "../messages";

const MIN_PASSWORD = 10;

/** Centered card on the scene backdrop. */
function AuthFrame({ title, description, children, footer }: { title: string; description?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-scene px-4 py-10">
      <main className="w-full max-w-[420px]">
        <Card>
          <div className="grid gap-1.5 px-(--card-p) pt-(--card-p)">
            <h1 className="font-display text-[length:calc(24px*var(--display-scale,1))] leading-tight text-fg">{title}</h1>
            {description ? <p className="text-[13.5px] text-fg-muted">{description}</p> : null}
          </div>
          <CardBody>{children}</CardBody>
        </Card>
        {footer ? <div className="mt-4 text-center text-[13px] text-fg-muted">{footer}</div> : null}
      </main>
    </div>
  );
}

function useSubmit() {
  const { errorText } = useAdmin();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [issues, setIssues] = React.useState<Record<string, string>>({});
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setIssues({});
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
      setIssues(fieldIssues(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, issues, setError, run };
}

function ErrorAlert({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <Alert tone="danger" live="assertive" className="mb-4">
      {error}
    </Alert>
  );
}

function passwordProblem(m: ReturnType<typeof useAdmin>["m"], password: string, confirm?: string): string | null {
  if ([...password].length < MIN_PASSWORD) return m.auth.passwordShort;
  if (confirm !== undefined && confirm !== password) return m.auth.passwordMismatch;
  return null;
}

export function SetupScreen({ onDone }: { onDone: () => Promise<void> }) {
  const { m, client, locale } = useAdmin();
  const { busy, error, issues, setError, run } = useSubmit();
  const [siteLocale, setSiteLocale] = React.useState(locale.split("-")[0] || "en");
  return (
    <AuthFrame title={m.auth.setupTitle} description={m.auth.setupText}>
      <ErrorAlert error={error} />
      <form
        className="grid gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const password = String(fd.get("password") ?? "");
          const problem = passwordProblem(m, password);
          if (problem) return setError(problem);
          const token = String(fd.get("setupToken") ?? "").trim();
          void run(async () => {
            await client.setup({
              siteName: String(fd.get("siteName") ?? ""),
              name: String(fd.get("name") ?? ""),
              email: String(fd.get("email") ?? ""),
              password,
              locale: siteLocale,
              ...(token ? { setupToken: token } : {}),
            });
            await onDone();
          });
        }}
      >
        <Field label={m.auth.siteName} required error={issues.siteName}>
          <Input name="siteName" autoComplete="organization" required />
        </Field>
        <Field label={m.auth.siteLanguage}>
          <NativeSelect value={siteLocale} onChange={(e) => setSiteLocale(e.target.value)} items={ADMIN_LOCALES.map((l) => ({ value: l.code, label: l.label }))} />
        </Field>
        <Field label={m.auth.yourName} required error={issues.name}>
          <Input name="name" autoComplete="name" required />
        </Field>
        <Field label={m.auth.email} required error={issues.email}>
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label={m.auth.password} hint={m.auth.passwordHint} required error={issues.password}>
          <Input name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} />
        </Field>
        <Field label={m.auth.setupToken} hint={m.auth.setupTokenHint} optional>
          <Input name="setupToken" autoComplete="off" />
        </Field>
        <Button type="submit" variant="primary" block loading={busy}>
          {m.auth.createSite}
        </Button>
      </form>
    </AuthFrame>
  );
}

export function LoginScreen({ onDone }: { onDone: () => Promise<void> }) {
  const { m, client, href, navigate } = useAdmin();
  const { busy, error, run } = useSubmit();
  return (
    <AuthFrame title={m.auth.loginTitle} description={m.auth.loginText}>
      <ErrorAlert error={error} />
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          void run(async () => {
            await client.login(String(fd.get("email") ?? ""), String(fd.get("password") ?? ""));
            await onDone();
          });
        }}
      >
        <Field label={m.auth.email} required>
          <Input name="email" type="email" autoComplete="username" required autoFocus />
        </Field>
        <Field
          label={m.auth.password}
          required
          labelAction={
            <a
              href={href("forgot")}
              className="text-[13px] text-accent-ink underline-offset-4 hover:underline focus-ring rounded-ui-sm"
              onClick={(e) => {
                e.preventDefault();
                navigate(href("forgot"));
              }}
            >
              {m.auth.forgot}
            </a>
          }
        >
          <Input name="password" type="password" autoComplete="current-password" required />
        </Field>
        <Button type="submit" variant="primary" block loading={busy}>
          {m.auth.signIn}
        </Button>
      </form>
    </AuthFrame>
  );
}

function BackToLogin() {
  const { m, href, navigate } = useAdmin();
  return (
    <a
      href={href("login")}
      className="text-accent-ink underline-offset-4 hover:underline focus-ring rounded-ui-sm"
      onClick={(e) => {
        e.preventDefault();
        navigate(href("login"));
      }}
    >
      {m.auth.toLogin}
    </a>
  );
}

export function ForgotScreen() {
  const { m, f, client, session } = useAdmin();
  const { busy, error, run } = useSubmit();
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  return (
    <AuthFrame title={m.auth.forgotTitle} description={m.auth.forgotText} footer={<BackToLogin />}>
      {!session.features.mail ? (
        <Alert tone="warning">{m.auth.forgotNoMail}</Alert>
      ) : sentTo ? (
        <Alert tone="success" live="polite">
          {f(m.auth.forgotSent, { email: sentTo })}
        </Alert>
      ) : (
        <>
          <ErrorAlert error={error} />
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const email = String(new FormData(e.currentTarget).get("email") ?? "");
              void run(async () => {
                await client.forgotPassword(email);
                setSentTo(email);
              });
            }}
          >
            <Field label={m.auth.email} required>
              <Input name="email" type="email" autoComplete="email" required autoFocus />
            </Field>
            <Button type="submit" variant="primary" block loading={busy}>
              {m.auth.sendLink}
            </Button>
          </form>
        </>
      )}
    </AuthFrame>
  );
}

export function ResetScreen() {
  const { m, client, query } = useAdmin();
  const token = query.get("token") ?? "";
  const { busy, error, setError, run } = useSubmit();
  const [done, setDone] = React.useState(false);
  return (
    <AuthFrame title={m.auth.resetTitle} description={m.auth.resetText} footer={<BackToLogin />}>
      {!token ? (
        <Alert tone="danger">{m.auth.missingToken}</Alert>
      ) : done ? (
        <Alert tone="success" live="polite">
          {m.auth.resetDone}
        </Alert>
      ) : (
        <>
          <ErrorAlert error={error} />
          <form
            className="grid gap-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const password = String(fd.get("password") ?? "");
              const problem = passwordProblem(m, password, String(fd.get("confirm") ?? ""));
              if (problem) return setError(problem);
              void run(async () => {
                await client.resetPassword(token, password);
                setDone(true);
              });
            }}
          >
            <Field label={m.auth.newPassword} hint={m.auth.passwordHint} required>
              <Input name="password" type="password" autoComplete="new-password" required autoFocus />
            </Field>
            <Field label={m.auth.confirmPassword} required>
              <Input name="confirm" type="password" autoComplete="new-password" required />
            </Field>
            <Button type="submit" variant="primary" block loading={busy}>
              {m.auth.setPassword}
            </Button>
          </form>
        </>
      )}
    </AuthFrame>
  );
}

export function InviteScreen({ onDone }: { onDone: () => Promise<void> }) {
  const { m, client, query } = useAdmin();
  const token = query.get("token") ?? "";
  const { busy, error, setError, run } = useSubmit();
  return (
    <AuthFrame title={m.auth.inviteTitle} description={m.auth.inviteText} footer={<BackToLogin />}>
      {!token ? (
        <Alert tone="danger">{m.auth.missingToken}</Alert>
      ) : (
        <>
          <ErrorAlert error={error} />
          <form
            className="grid gap-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const password = String(fd.get("password") ?? "");
              const problem = passwordProblem(m, password, String(fd.get("confirm") ?? ""));
              if (problem) return setError(problem);
              const name = String(fd.get("name") ?? "").trim();
              void run(async () => {
                await client.acceptInvite(token, password, name || undefined);
                await onDone();
              });
            }}
          >
            <Field label={m.auth.yourName} optional>
              <Input name="name" autoComplete="name" />
            </Field>
            <Field label={m.auth.password} hint={m.auth.passwordHint} required>
              <Input name="password" type="password" autoComplete="new-password" required autoFocus />
            </Field>
            <Field label={m.auth.confirmPassword} required>
              <Input name="confirm" type="password" autoComplete="new-password" required />
            </Field>
            <Button type="submit" variant="primary" block loading={busy}>
              {m.auth.joinSite}
            </Button>
          </form>
        </>
      )}
    </AuthFrame>
  );
}
