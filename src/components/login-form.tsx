"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { Mark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEV_DASHBOARD_PASSWORD } from "@/lib/config";

type SessionConfig = {
  devPasswordFallback: boolean;
};

export function LoginForm({ loginError = false }: { loginError?: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(
    loginError ? "That password doesn't open the bench." : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [config, setConfig] = useState<SessionConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session")
      .then((response) => response.json())
      .then((data: SessionConfig) => {
        if (!cancelled) setConfig(data);
      })
      .catch(() => {
        if (!cancelled) setConfig(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (response.status === 401) {
        setError("That password doesn't open the bench.");
        return;
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "Couldn't sign in.");
        return;
      }
      router.push("/admin");
      router.refresh();
    } catch {
      setError("Couldn't reach the bench. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-full w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
      <div className="rounded-3xl border border-border bg-card/80 p-6 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.85)] sm:p-8">
        <div className="flex items-center gap-3">
          <Mark />
          <div>
            <p className="text-[11px] font-medium tracking-[0.22em] text-brass uppercase">Mildura, VIC</p>
            <h1 className="font-display text-3xl leading-none text-foreground">Quantum Engraving</h1>
          </div>
        </div>
        <p className="mt-5 text-sm leading-6 text-muted-foreground">
          Jason&apos;s bench for Messenger orders, walk-ins, and pickup notes. Customers never see this page.
        </p>

        {config?.devPasswordFallback ? (
          <div role="alert" className="mt-5 rounded-2xl border border-primary/40 bg-primary/10 px-3 py-3 text-sm">
            <p className="font-medium text-foreground">Development password in use</p>
            <p className="mt-1 leading-6 text-muted-foreground">
              <span className="font-medium text-foreground">DASHBOARD_PASSWORD</span> is not set. Sign in with{" "}
              <span className="font-mono text-foreground">{DEV_DASHBOARD_PASSWORD}</span>. Set the variable before
              anyone else can reach this page.
            </p>
          </div>
        ) : null}

        <form className="mt-6 space-y-4" method="post" action="/api/auth/login" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="password">Workshop password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="h-11"
              required
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="h-11 w-full text-base" disabled={submitting}>
            {submitting ? "Opening the bench..." : "Open the bench"}
          </Button>
        </form>
        <p className="mt-5 text-center text-sm">
          <a href="/" className="text-brass underline-offset-4 hover:underline">
            Back to Quantum Engraving
          </a>
        </p>
      </div>
    </main>
  );
}
