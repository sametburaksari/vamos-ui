"use client";
// Activity: the audit log (sign-ins and changes), newest first, with "load more".

import * as React from "react";
import { AuditLog, type AuditEvent } from "@vamos-ui/react";
import type { AuditEntry } from "../../../model/schemas";
import { useAdmin } from "../context";
import { ListSkeleton, Screen, ScreenError, ScreenHeader } from "../feedback";

const PAGE = 50;

export function toAuditEvent(e: AuditEntry, systemLabel: string): AuditEvent {
  return {
    id: e.id,
    at: e.at,
    actor: e.actor ? { id: e.actor.id, name: e.actor.email, type: "user" } : { id: "system", name: systemLabel, type: "system" },
    action: e.action,
    ...(e.target ? { target: { type: e.target.type, id: e.target.id } } : {}),
    ...(e.ip ? { ip: e.ip } : {}),
    ...(e.meta ? { metadata: e.meta } : {}),
    severity: /failed|locked/.test(e.action) ? "warning" : e.action.endsWith(".delete") ? "critical" : "info",
  };
}

export function ActivityScreen() {
  const { client, m } = useAdmin();
  const [events, setEvents] = React.useState<AuditEvent[] | null>(null);
  const [cursor, setCursor] = React.useState<string | undefined>(undefined);
  const [error, setError] = React.useState<unknown>(null);
  const [loading, setLoading] = React.useState(false);

  const load = React.useCallback(
    async (from?: string) => {
      setLoading(true);
      setError(null);
      try {
        const page = await client.audit.list({ limit: PAGE, ...(from ? { cursor: from } : {}) });
        const mapped = page.items.map((e) => toAuditEvent(e, m.activity.system));
        setEvents((prev) => (from && prev ? [...prev, ...mapped] : mapped));
        setCursor(page.cursor);
      } catch (e) {
        setError(e);
      } finally {
        setLoading(false);
      }
    },
    [client, m.activity.system],
  );
  React.useEffect(() => void load(), [load]);

  return (
    <Screen wide>
      <ScreenHeader title={m.activity.title} description={m.activity.description} />
      {error && !events ? (
        <ScreenError error={error} onRetry={() => void load()} />
      ) : !events ? (
        <ListSkeleton columns={4} />
      ) : (
        <AuditLog events={events} actionLabels={m.activity.actions} hasMore={!!cursor} onLoadMore={() => load(cursor)} loading={loading} height="min(70vh, 48rem)" />
      )}
    </Screen>
  );
}
