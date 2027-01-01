import { Container } from "@vamos-ui/react/blocks";

export function PageHead({ title, lead }: { title: string; lead?: string }) {
  return (
    <Container className="pt-10 pb-6 @container">
      <h1 className="text-display-m font-semibold tracking-tight">{title}</h1>
      {lead ? <p className="mt-2 max-w-2xl text-lead text-fg-muted">{lead}</p> : null}
    </Container>
  );
}
