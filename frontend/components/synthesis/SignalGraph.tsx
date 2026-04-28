"use client";

import { Loader2 } from "lucide-react";
import dynamic from "next/dynamic";

import type { SignalGraphCanvasProps } from "./SignalGraphCanvas";

const SignalGraphCanvas = dynamic(() => import("./SignalGraphCanvas"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[min(70vh,520px)] w-full min-h-[320px] flex-col items-center justify-center gap-2 rounded-xl border border-border bg-surface/60 text-muted">
      <Loader2 className="h-4 w-4 animate-spin" />
      <span className="text-[12.5px]">Loading graph…</span>
    </div>
  ),
});

export function SignalGraph(props: SignalGraphCanvasProps) {
  return <SignalGraphCanvas {...props} />;
}
