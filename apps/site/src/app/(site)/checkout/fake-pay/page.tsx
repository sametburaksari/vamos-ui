// TESTS ONLY: the fake provider's "payment page". 404 unless VAMOS_FAKE_PAYMENTS=1 outside production.
import { notFound } from "next/navigation";
import { Container } from "@vamos-ui/react/blocks";
import { formatMoney } from "@vamos-ui/react/commerce";
import { fakePayments } from "@/lib/server/env";
import { DECLINE_SUFFIX, readFakeToken } from "@/lib/server/fake-iyzico";
import { storePage } from "@/lib/server/page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { title: "Test payment", robots: { index: false } };

export default async function FakePay({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  let on = false;
  try {
    on = fakePayments();
  } catch {
    on = false;
  }
  if (!on) notFound();
  const { token = "" } = await searchParams;
  const data = readFakeToken(token);
  if (!data) notFound();
  const { t, locale } = await storePage();
  // iyzico sends decimal strings ("499.0"); show them like the rest of the store.
  const amount = formatMoney(Math.round(Number(data.p) * 100), data.cur, locale.startsWith("tr") ? "tr-TR" : "en-US", "narrowSymbol");
  return (
    <main id="main">
      <Container className="max-w-lg py-16">
        <h1 className="text-display-m font-semibold">{t.fakePayTitle}</h1>
        <p className="mt-2 text-fg-muted">{t.fakePayText}</p>
        <p className="mt-6 text-h3 font-semibold tabular-nums" data-testid="fake-amount">
          {amount}
        </p>
        <form method="post" action={data.cb} className="mt-6 flex gap-3">
          <button name="token" value={token} className="h-12 rounded-control bg-accent px-6 font-semibold text-accent-fg">
            {t.fakePay}
          </button>
          <button name="token" value={token + DECLINE_SUFFIX} className="h-12 rounded-control border border-field-border px-6">
            {t.fakeDecline}
          </button>
        </form>
      </Container>
    </main>
  );
}
