"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { getToken, getUser } from "@/lib/auth";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    const user = getUser();
    router.replace(user?.has_product ? "/projects" : "/onboarding");
  }, [router]);

  return (
    <main className="flex h-screen items-center justify-center bg-bg">
      <div className="flex items-center gap-3 text-muted">
        <span className="h-2 w-2 animate-pulse rounded-full bg-primary" />
        <span className="text-sm">Routing…</span>
      </div>
    </main>
  );
}
