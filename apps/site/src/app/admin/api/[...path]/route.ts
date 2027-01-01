import { adminApi } from "@/lib/server/admin-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handle = (req: Request) => adminApi()(req);
export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
