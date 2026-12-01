export const FACEBOOK_REVIEW_URL = "https://www.facebook.com/1191214420747962/reviews";
export const FACEBOOK_PAGE_URL = "https://www.facebook.com/1191214420747962";
export const MESSENGER_URL = "https://m.me/1191214420747962";

export function googleReviewUrl(env: Record<string, string | undefined> = process.env): string | null {
  const value = env.GOOGLE_REVIEW_URL?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function reviewNudgeDelayHours(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.REVIEW_NUDGE_DELAY_HOURS);
  if (!Number.isFinite(raw)) return 3;
  return Math.min(4, Math.max(2, Math.round(raw)));
}

export function reviewFirstName(customerName: string): string {
  const first = customerName.trim().split(/\s+/)[0];
  return first || "there";
}

export function reviewMessengerText(input: {
  customerName: string;
  orderRef: string;
  googleUrl: string | null;
}): string {
  const firstName = reviewFirstName(input.customerName);
  const googleLine = input.googleUrl ? `Google: ${input.googleUrl}` : null;
  const lines = [
    `Hi ${firstName}, thanks for picking up your Quantum Engraving order ${input.orderRef} in Mildura - we hope you love it.`,
    "",
    "If you have a moment, an honest review helps other locals find us:",
    "",
    `Facebook: ${FACEBOOK_REVIEW_URL}`,
  ];
  if (googleLine) lines.push(googleLine);
  lines.push(
    "",
    "If anything is not quite right, just reply here and we'll make it right.",
    "",
    "Thanks again,",
    "Jason",
    "Quantum Engraving",
  );
  return lines.join("\n");
}

export function reviewEmail(input: {
  customerName: string;
  orderRef: string;
  googleUrl: string | null;
}): { subject: string; text: string; html: string } {
  const firstName = reviewFirstName(input.customerName);
  const googleLine = input.googleUrl ? `Review on Google: ${input.googleUrl}` : null;
  const lines = [
    `Hi ${firstName},`,
    "",
    `Thanks for picking up your Quantum Engraving order ${input.orderRef} in Mildura. We hope you love it.`,
    "",
    "If you have a moment, an honest review helps other Mildura locals find us:",
    "",
    `Review on Facebook: ${FACEBOOK_REVIEW_URL}`,
  ];
  if (googleLine) lines.push(googleLine);
  lines.push(
    "",
    "If anything is not quite right, reply to this email or call 0466 716 023 and we'll make it right.",
    "",
    "Thanks again,",
    "Jason",
    "Quantum Engraving",
    "Mildura, VIC",
    "quantum.engravings@gmail.com",
    "0466 716 023",
    "https://quantum-engraving.com",
  );
  const text = lines.join("\n");
  const html = [
    '<div style="background:#140e0a;color:#f6f1e7;padding:24px;font-family:Arial,sans-serif">',
    '<p style="color:#eccd8c;letter-spacing:0.16em;font-size:12px;margin:0 0 16px">QUANTUM ENGRAVING</p>',
    `<pre style="white-space:pre-wrap;font-family:Arial,sans-serif;font-size:15px;line-height:1.5;margin:0">${escapeHtml(text)}</pre>`,
    "</div>",
  ].join("");
  return {
    subject: `Thanks for picking up your order ${input.orderRef}`,
    text,
    html,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function orderHasReviewChannel(order: {
  customerPsid: string | null;
  messengerThreadId: string | null;
  customerEmail: string | null;
}): boolean {
  return Boolean(order.customerPsid || order.messengerThreadId || order.customerEmail);
}
