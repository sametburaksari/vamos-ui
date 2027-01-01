"use client";
// Loading, error and empty states shared by the screens, plus a small data hook.

import * as React from "react";
import { Button, EmptyState, PageHeader, Skeleton, SkeletonGroup, SkeletonRow } from "@vamos-ui/react";
import { AdminApiError } from "../../api/client";
import { useAdmin } from "./context";

export interface AsyncState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
  /** Optimistic local update. */
  setData: React.Dispatch<React.SetStateAction<T | undefined>>;
}

/** Runs `load` on mount and when `deps` change; keeps the last data while reloading. */
export function useAsync<T>(load: () => Promise<T>, deps: React.DependencyList): AsyncState<T> {
  const [data, setData] = React.useState<T | undefined>(undefined);
  const [error, setError] = React.useState<unknown>(null);
  const [loading, setLoading] = React.useState(true);
  const seq = React.useRef(0);
  const loadRef = React.useRef(load);
  loadRef.current = load;
  const run = React.useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const v = await loadRef.current();
      if (id === seq.current) setData(v);
    } catch (e) {
      if (id === seq.current) setError(e);
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => void run(), deps);
  return { data, error, loading, reload: run, setData };
}

/** A load error with a retry button. */
export function ScreenError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { errorText, m, refreshSession } = useAdmin();
  // The session expired or was revoked elsewhere: re-read it so the shell shows the sign-in screen.
  React.useEffect(() => {
    if (error instanceof AdminApiError && error.code === "unauthorized") void refreshSession().catch(() => undefined);
  }, [error, refreshSession]);
  return (
    <EmptyState
      kind="error"
      size="md"
      title={m.common.unknownError}
      description={errorText(error)}
      actions={onRetry ? <Button onClick={onRetry}>{m.common.retry}</Button> : undefined}
    />
  );
}

/** Placeholder rows while a list loads. */
export function ListSkeleton({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <SkeletonGroup className="grid gap-1 rounded-ui border border-line p-2">
      {Array.from({ length: rows }, (_, i) => (
        <SkeletonRow key={i} columns={columns} />
      ))}
    </SkeletonGroup>
  );
}

export function FormSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <SkeletonGroup className="grid max-w-2xl gap-5">
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className="grid gap-2">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-(--control-h) w-full" />
        </div>
      ))}
    </SkeletonGroup>
  );
}

export function NotFoundScreen() {
  const { m, navigate, href } = useAdmin();
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <EmptyState
        kind="no-results"
        size="lg"
        as="h2"
        title={m.shell.notFoundTitle}
        description={m.shell.notFoundText}
        actions={<Button onClick={() => navigate(href(""))}>{m.shell.toDashboard}</Button>}
      />
    </div>
  );
}

export function ForbiddenScreen() {
  const { m, navigate, href } = useAdmin();
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <EmptyState
        kind="forbidden"
        size="lg"
        as="h2"
        title={m.shell.forbiddenTitle}
        description={m.shell.forbiddenText}
        actions={<Button onClick={() => navigate(href(""))}>{m.shell.toDashboard}</Button>}
      />
    </div>
  );
}

interface BoundaryProps {
  /** Changing it clears a caught error (the route path). */
  resetKey: string;
  fallback: (reset: () => void) => React.ReactNode;
  onError?: (error: unknown) => void;
  children: React.ReactNode;
}

/** Keeps a crashing screen (or extension) from taking the whole admin down. */
export class ScreenBoundary extends React.Component<BoundaryProps, { error: unknown; key: string }> {
  state = { error: null as unknown, key: this.props.resetKey };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  static getDerivedStateFromProps(props: BoundaryProps, state: { error: unknown; key: string }) {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }
  componentDidCatch(error: unknown) {
    this.props.onError?.(error);
  }
  render() {
    if (this.state.error) return this.props.fallback(() => this.setState({ error: null }));
    return this.props.children;
  }
}

export function CrashScreen({ onRetry }: { onRetry: () => void }) {
  const { m, navigate, href } = useAdmin();
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <EmptyState
        kind="error"
        size="lg"
        as="h2"
        title={m.shell.crashTitle}
        description={m.shell.crashText}
        actions={
          <>
            <Button variant="primary" onClick={onRetry}>
              {m.common.retry}
            </Button>
            <Button onClick={() => navigate(href(""))}>{m.shell.toDashboard}</Button>
          </>
        }
      />
    </div>
  );
}

/** The standard top of a screen. */
export function ScreenHeader(props: React.ComponentProps<typeof PageHeader>) {
  return <PageHeader size="md" {...props} />;
}

/** Centered column every core screen sits in. */
export function Screen({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return <div className={wide ? "mx-auto w-full max-w-[1280px]" : "mx-auto w-full max-w-[1080px]"}>{children}</div>;
}
