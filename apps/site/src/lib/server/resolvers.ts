// Live data for blocks with a `f.query` field: the product grid shows the store's own products. NODE-ONLY.
import type { Resolvers } from "@vamos-ui/react/render";
import { listProducts, toCard } from "./storefront";

interface ProductQuery {
  kind: "latest" | "category" | "manual";
  limit?: number;
  category?: string;
  ids?: string[];
}

export const resolvers: Resolvers = {
  async products(query) {
    const q = query as ProductQuery;
    const all = await listProducts();
    const ids = q.ids ?? [];
    const picked =
      q.kind === "manual"
        ? ids.flatMap((id) => all.find((p) => p.id === id || p.slug === id) ?? [])
        : q.kind === "category"
          ? all.filter((p) => q.category !== undefined && p.categories.includes(q.category))
          : [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return picked.slice(0, q.limit ?? 8).map(toCard);
  },
};
