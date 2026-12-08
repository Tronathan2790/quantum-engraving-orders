/**
 * STAGING REVIEW BUILD ONLY. This file and every use of it live only on the
 * review/quantity-deals-staging branch. Never merge it or deploy it to production.
 *
 * The Vercel project has no Git link, so branch-only Preview settings are not
 * available. These switches isolate this one Preview in code instead, whatever the
 * shared Preview settings say:
 * - orders go to a throwaway SQLite file in /tmp (never the shared database),
 * - the order webhook is never called,
 * - no email is sent,
 * - quantity deals are on (same as PUBLISH_BUNDLE_DEALS=true).
 */
export const STAGING_REVIEW = true;
export const STAGING_SQLITE_PATH = "/tmp/qe-staging-orders.db";
