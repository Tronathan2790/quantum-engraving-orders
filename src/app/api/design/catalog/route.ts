import { json } from "@/lib/http";
import { publishFlagsFromEnv } from "@/lib/offers";

/** Read-only catalog flags. Opening /design does not write a design link. */
export async function GET() {
  return json({
    publish: publishFlagsFromEnv(),
    defaultKey: "QE-BB-L",
  });
}
