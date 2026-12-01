import { getDesignLinkView } from "@/lib/design-links";
import { json } from "@/lib/http";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const view = await getDesignLinkView(token);
  const status = view.state === "missing" ? 404 : 200;
  return json(view, status);
}
