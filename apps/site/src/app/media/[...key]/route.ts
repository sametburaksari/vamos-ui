// Uploaded media from DATA_DIR/media (builder `mediaHandler`: content type, nosniff, long cache).
import { mediaHandler } from "@vamos-ui/builder/server";
import { blobs } from "@/lib/server/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handle = (req: Request) => mediaHandler(blobs(), { basePath: "/media" })(req);
export { handle as GET, handle as HEAD };
