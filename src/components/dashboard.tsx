"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Mark } from "@/components/brand";
import { DesignerLinkDialog } from "@/components/designer-link-dialog";
import { NewOrderDialog } from "@/components/new-order-dialog";
import { OrderCard } from "@/components/order-card";
import { SummaryCards } from "@/components/summary-cards";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { summarizeOrders } from "@/lib/format";
import type { Order } from "@/lib/types";

type Filter = "active" | "unpaid" | "completed" | "all";

type SessionInfo = {
  authenticated: boolean;
  devPasswordFallback: boolean;
  apiKeyConfigured: boolean;
  webhookConfigured: boolean;
  sessionSecretConfigured: boolean;
  reviewNudgeDelayHours?: number;
};

const emptySummary = { pending: 0, completedToday: 0, awaitingPayment: 0, revenueAud: 0 };

export function Dashboard() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [filter, setFilter] = useState<Filter>("active");
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<"connecting" | "live" | "offline">("connecting");
  const [creating, setCreating] = useState(false);
  const [linking, setLinking] = useState(false);
  const [freshIds, setFreshIds] = useState<string[]>([]);
  const [clock, setClock] = useState<Date | null>(null);
  const knownIds = useRef<Set<string> | null>(null);
  const inflight = useRef(0);

  const goToLogin = useCallback(() => {
    router.push("/login");
    router.refresh();
  }, [router]);

  const applyOrders = useCallback((next: Order[], announce: boolean) => {
    const previous = knownIds.current;
    if (announce && previous) {
      const arrived = next.filter((order) => !previous.has(order.id));
      if (arrived.length === 1) {
        toast(`New order ${arrived[0].orderNumber}`, { description: arrived[0].customerName });
      } else if (arrived.length > 1) {
        toast(`${arrived.length} new orders on the bench`);
      }
      if (arrived.length > 0) {
        const ids = arrived.map((order) => order.id);
        setFreshIds(ids);
        window.setTimeout(() => {
          setFreshIds((current) => current.filter((id) => !ids.includes(id)));
        }, 5000);
      }
    }
    knownIds.current = new Set(next.map((order) => order.id));
    setOrders(next);
  }, []);

  const refresh = useCallback(
    async (announce: boolean) => {
      if (inflight.current > 0) return;
      try {
        const [sessionResponse, ordersResponse] = await Promise.all([
          fetch("/api/auth/session", { cache: "no-store" }),
          fetch("/api/orders", { cache: "no-store" }),
        ]);
        if (ordersResponse.status === 401 || sessionResponse.status === 401) {
          goToLogin();
          return;
        }
        if (!sessionResponse.ok || !ordersResponse.ok) {
          throw new Error("The bench didn't respond.");
        }
        const sessionBody = (await sessionResponse.json()) as SessionInfo;
        if (!sessionBody.authenticated) {
          goToLogin();
          return;
        }
        const ordersBody = (await ordersResponse.json()) as { orders: Order[] };
        if (inflight.current > 0) return;
        setSession(sessionBody);
        applyOrders(ordersBody.orders, announce);
        setPhase("ready");
        setError(null);
        setLive("live");
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "The bench didn't load.";
        setLive("offline");
        setError(message);
        setPhase((current) => (current === "loading" ? "error" : current));
      }
    },
    [applyOrders, goToLogin],
  );

  useEffect(() => {
    const update = () => setClock(new Date());
    const first = window.setTimeout(update, 0);
    const clockTimer = window.setInterval(update, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(clockTimer);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer = 0;

    const tick = async (announce: boolean) => {
      if (cancelled) return;
      if (document.hidden) {
        timer = window.setTimeout(() => void tick(true), 8000);
        return;
      }
      await refresh(announce);
      if (!cancelled) timer = window.setTimeout(() => void tick(true), 4000);
    };

    void tick(false);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [refresh]);

  const summary = useMemo(
    () => (clock ? summarizeOrders(orders, clock) : emptySummary),
    [orders, clock],
  );
  const counts = useMemo(
    () => ({
      active: orders.filter((order) => order.status !== "completed").length,
      unpaid: orders.filter((order) => order.payIdStatus !== "paid").length,
      completed: orders.filter((order) => order.status === "completed").length,
      all: orders.length,
    }),
    [orders],
  );
  const visible = orders.filter((order) => {
    if (filter === "active") return order.status !== "completed";
    if (filter === "unpaid") return order.payIdStatus !== "paid";
    if (filter === "completed") return order.status === "completed";
    return true;
  });

  function replaceOrder(updated: Order, event: "completed" | "updated" | "retried") {
    const next = orders.map((order) => (order.id === updated.id ? updated : order));
    knownIds.current = new Set(next.map((order) => order.id));
    setOrders(next);
    if (event === "updated") return;
    const description =
      updated.webhookStatus === "sent"
        ? "Customer notified."
        : updated.webhookStatus === "failed"
          ? "Webhook failed. Retry the notification when you're ready."
          : "No webhook is configured, so the customer was not messaged.";
    const title = event === "completed" ? `${updated.orderNumber} completed` : description;
    if (updated.webhookStatus === "failed") {
      toast.error(event === "completed" ? title : "Webhook failed", { description });
      return;
    }
    toast(title, { description: event === "completed" ? description : updated.orderNumber });
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    goToLogin();
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-5 sm:py-8">
      <a
        href="#orders"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to orders
      </a>
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div className="flex min-w-0 items-center gap-3">
          <Mark className="size-11 shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] font-medium tracking-[0.22em] text-brass uppercase">Mildura, VIC</p>
            <h1 className="font-display text-3xl leading-none sm:text-4xl">Quantum Engraving</h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" className="h-10 px-3" onClick={() => setLinking(true)}>
            New Designer Link
          </Button>
          <Button type="button" className="h-10 px-3" onClick={() => setCreating(true)}>
            + New Order
          </Button>
          <Button type="button" variant="outline" className="h-10 px-3" onClick={logout}>
            Log out
          </Button>
        </div>
      </header>

      <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <p>Live jobs from Messenger and the front counter.</p>
        <p className="inline-flex items-center gap-2">
          <span className="relative flex size-2">
            {live === "live" ? (
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-70" />
            ) : null}
            <span
              className={`relative inline-flex size-2 rounded-full ${
                live === "offline" ? "bg-destructive" : "bg-primary"
              }`}
            />
          </span>
          {live === "live" ? "Live" : live === "offline" ? "Reconnecting" : "Connecting"}
        </p>
      </div>

      {session &&
      (!session.apiKeyConfigured ||
        !session.webhookConfigured ||
        !session.sessionSecretConfigured ||
        session.devPasswordFallback) ? (
        <div className="mt-4 space-y-2">
          {session.devPasswordFallback ? (
            <Notice>
              DASHBOARD_PASSWORD is not set, so this bench is using the insecure development password.
            </Notice>
          ) : null}
          {!session.sessionSecretConfigured ? (
            <Notice>SESSION_SECRET is not set. Sessions are signed with a development key.</Notice>
          ) : null}
          {!session.apiKeyConfigured ? (
            <Notice>ORDERS_API_KEY is not set. Messenger Monitor cannot submit orders until you add it.</Notice>
          ) : null}
          {!session.webhookConfigured ? (
            <Notice>
              ORDER_COMPLETED_WEBHOOK_URL is not set. Marking a job completed will not message the customer.
            </Notice>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5">
        <SummaryCards summary={phase === "ready" ? summary : emptySummary} />
      </div>

      <div className="mt-5">
        <Tabs
          value={filter}
          onValueChange={(value) => {
            if (value === "active" || value === "unpaid" || value === "completed" || value === "all") {
              setFilter(value);
            }
          }}
        >
          <TabsList aria-label="Order filters" className="grid h-auto min-h-11 w-full grid-cols-4">
            <TabsTrigger value="active" className="px-1 text-[11px] whitespace-normal sm:text-sm">
              Active {counts.active}
            </TabsTrigger>
            <TabsTrigger value="unpaid" className="px-1 text-[11px] whitespace-normal sm:text-sm">
              Unpaid {counts.unpaid}
            </TabsTrigger>
            <TabsTrigger value="completed" className="px-1 text-[11px] whitespace-normal sm:text-sm">
              Completed {counts.completed}
            </TabsTrigger>
            <TabsTrigger value="all" className="px-1 text-[11px] whitespace-normal sm:text-sm">
              All {counts.all}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <section id="orders" className="mt-4 flex flex-1 flex-col gap-3 pb-10" aria-live="polite">
        {phase === "loading" ? <OrderSkeleton /> : null}
        {phase === "error" ? (
          <div role="alert" className="rounded-2xl border border-destructive/40 bg-card px-4 py-8 text-center">
            <h2 className="font-display text-2xl">The bench didn&apos;t load</h2>
            <p className="mt-2 text-sm text-muted-foreground">{error}</p>
            <Button type="button" className="mt-4 h-10" onClick={() => void refresh(false)}>
              Try again
            </Button>
          </div>
        ) : null}
        {phase === "ready" && visible.length === 0 ? (
          <EmptyState filter={filter} onCreate={() => setCreating(true)} />
        ) : null}
        {phase === "ready"
          ? visible.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                fresh={freshIds.includes(order.id)}
                webhookConfigured={session?.webhookConfigured ?? false}
                reviewNudgeDelayHours={session?.reviewNudgeDelayHours ?? 3}
                onUnauthorized={goToLogin}
                onBusy={(busy) => {
                  inflight.current += busy ? 1 : -1;
                }}
                onChange={replaceOrder}
              />
            ))
          : null}
        {phase === "ready" && live === "offline" && error ? (
          <p role="status" className="text-center text-xs text-destructive">
            Live update failed. {error}
          </p>
        ) : null}
      </section>

      <DesignerLinkDialog open={linking} onOpenChange={setLinking} />
      <NewOrderDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(order) => {
          const next = [order, ...orders.filter((item) => item.id !== order.id)];
          knownIds.current = new Set(next.map((item) => item.id));
          setOrders(next);
          setFilter("active");
          setFreshIds([order.id]);
          toast(`${order.orderNumber} added to the bench`, { description: order.customerName });
        }}
      />
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-sm leading-6">
      {children}
    </p>
  );
}

function EmptyState({ filter, onCreate }: { filter: Filter; onCreate: () => void }) {
  const copy =
    filter === "completed"
      ? "Nothing has been marked completed yet."
      : filter === "unpaid"
        ? "No orders are waiting on PayID."
        : filter === "all"
        ? "No orders yet. Messenger jobs and walk-ins will sit here."
        : "The bench is clear. Messenger orders land here as soon as the bot confirms them.";
  return (
    <div className="rounded-2xl border border-dashed border-border px-4 py-12 text-center">
      <p className="font-display text-2xl text-brass">No jobs on the bench</p>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{copy}</p>
      {filter !== "completed" ? (
        <Button type="button" className="mt-5 h-10" onClick={onCreate}>
          + New Order
        </Button>
      ) : null}
    </div>
  );
}

function OrderSkeleton() {
  return (
    <div className="space-y-3" aria-hidden="true">
      {[0, 1].map((item) => (
        <div key={item} className="h-48 animate-pulse rounded-2xl border border-border bg-card/70" />
      ))}
    </div>
  );
}
