"use client";
// Account: profile (name, admin language), password change, sign out everywhere.

import * as React from "react";
import { Alert, Button, Card, CardBody, CardFooter, CardHeader, Field, Input, NativeSelect, toast, useConfirm } from "@vamos-ui/react";
import { useAdmin } from "../context";
import { Screen, ScreenHeader } from "../feedback";
import { ADMIN_LOCALES } from "../messages";

export function AccountScreen() {
  const { client, session, m, locale, setLocale, refreshSession, navigate, href, errorText } = useAdmin();
  const confirm = useConfirm();
  const user = session.user!;
  const a = m.account;

  const [name, setName] = React.useState(user.name);
  const [lang, setLang] = React.useState((user.locale ?? locale).split("-")[0]!);
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileError, setProfileError] = React.useState<string | null>(null);

  const [pw, setPw] = React.useState({ current: "", next: "", confirm: "" });
  const [savingPw, setSavingPw] = React.useState(false);
  const [pwError, setPwError] = React.useState<string | null>(null);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileError(null);
    try {
      await client.updateMe({ name: name.trim(), locale: lang });
      setLocale(lang);
      await refreshSession();
      toast.success(m.common.saved);
    } catch (err) {
      setProfileError(errorText(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if ([...pw.next].length < 10) return setPwError(m.auth.passwordShort);
    if (pw.next !== pw.confirm) return setPwError(m.auth.passwordMismatch);
    setSavingPw(true);
    setPwError(null);
    try {
      await client.changePassword(pw.current, pw.next);
      setPw({ current: "", next: "", confirm: "" });
      toast.success(a.passwordChanged);
    } catch (err) {
      setPwError(errorText(err));
    } finally {
      setSavingPw(false);
    }
  };

  const logoutAll = () =>
    confirm({
      title: a.logoutAllTitle,
      description: a.logoutAllText,
      tone: "danger",
      confirmLabel: a.logoutAll,
      cancelLabel: m.common.cancel,
      onConfirm: async () => {
        await client.logoutAll();
        await refreshSession().catch(() => undefined);
        navigate(href("login"), { replace: true });
      },
    });

  return (
    <Screen>
      <ScreenHeader title={a.title} description={a.description} />
      <div className="grid max-w-3xl gap-(--gap)">
        <Card>
          <form onSubmit={saveProfile}>
            <CardHeader titleAs="h2" title={a.profile} description={a.profileText} />
            <CardBody className="grid gap-4">
              {profileError ? (
                <Alert tone="danger" live="assertive">
                  {profileError}
                </Alert>
              ) : null}
              <Field label={a.name} required>
                <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={120} />
              </Field>
              <Field label={a.email} hint={a.emailText} readOnly>
                <Input value={user.email} readOnly />
              </Field>
              <Field label={a.role} readOnly>
                <Input value={m.users.roles[user.role]} readOnly />
              </Field>
              <Field label={a.language}>
                <NativeSelect value={lang} onChange={(e) => setLang(e.target.value)} items={ADMIN_LOCALES.map((l) => ({ value: l.code, label: l.label }))} />
              </Field>
            </CardBody>
            <CardFooter className="justify-end">
              <Button type="submit" variant="primary" loading={savingProfile} disabled={!name.trim()}>
                {m.common.save}
              </Button>
            </CardFooter>
          </form>
        </Card>

        <Card>
          <form onSubmit={changePassword} noValidate>
            <CardHeader titleAs="h2" title={a.password} description={a.passwordText} />
            <CardBody className="grid gap-4">
              {pwError ? (
                <Alert tone="danger" live="assertive">
                  {pwError}
                </Alert>
              ) : null}
              <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
              <Field label={a.currentPassword} required>
                <Input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" required />
              </Field>
              <Field label={m.auth.newPassword} hint={m.auth.passwordHint} required>
                <Input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" required />
              </Field>
              <Field label={m.auth.confirmPassword} required>
                <Input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" required />
              </Field>
            </CardBody>
            <CardFooter className="justify-end">
              <Button type="submit" variant="primary" loading={savingPw} disabled={!pw.current || !pw.next}>
                {a.changePassword}
              </Button>
            </CardFooter>
          </form>
        </Card>

        <Card>
          <CardHeader titleAs="h2" title={a.sessions} description={a.sessionsText} />
          <CardFooter className="justify-end">
            <Button variant="danger-ghost" onClick={() => void logoutAll()}>
              {a.logoutAll}
            </Button>
          </CardFooter>
        </Card>
      </div>
    </Screen>
  );
}
