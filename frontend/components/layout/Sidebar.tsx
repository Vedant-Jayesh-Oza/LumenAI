"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  GitBranch,
  Layers,
  MessageSquare,
  Package,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Target,
  Upload,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import {
  PROJECT_CONTEXT_EVENT,
  readActiveProjectName,
} from "@/lib/projectContext";
import { SPRINT_CONTEXT_EVENT, readSprintOkrLens } from "@/lib/sprintContext";
import { clsx } from "clsx";

type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
};

type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
};

const navGroups: NavGroup[] = [
  {
    id: "discover",
    label: "Discover · Inputs",
    items: [
      { label: "Upload", href: "/upload", icon: Upload },
      { label: "Synthesis", href: "/synthesis", icon: Sparkles },
    ],
  },
  {
    id: "shape",
    label: "Shape · Prioritize",
    items: [
      { label: "Features", href: "/features", icon: Layers },
      { label: "Pipeline", href: "/pipeline", icon: GitBranch },
    ],
  },
  {
    id: "deliver",
    label: "Deliver",
    items: [
      { label: "Comms", href: "/comms", icon: MessageSquare },
      { label: "Handoff", href: "/handoff", icon: Package },
    ],
  },
];

const settingsItems: NavItem[] = [
  { label: "Prompts", href: "/settings/prompts", icon: Settings },
  { label: "Tone & RICE", href: "/settings/tone", icon: SlidersHorizontal },
  { label: "Product", href: "/settings/product", icon: Box },
];

function isActiveLink(pathname: string, item: NavItem): boolean {
  if (pathname === item.href) return true;
  return pathname.startsWith(`${item.href}/`);
}

type StageStatus = "pending" | "started" | "completed";

function StageDot({ status }: { status: StageStatus }) {
  if (status === "completed") {
    return (
      <Check
        className="h-3 w-3 text-accent"
        strokeWidth={2.5}
        aria-label="Completed"
      />
    );
  }
  return (
    <span
      aria-label={status === "started" ? "In progress" : "Pending"}
      className={clsx(
        "block h-1.5 w-1.5 rounded-full",
        status === "started"
          ? "bg-accent"
          : "border border-sidebar-muted/50 bg-transparent"
      )}
    />
  );
}

function NavLink({
  item,
  active,
  status,
  compact = false,
}: {
  item: NavItem;
  active: boolean;
  status?: StageStatus;
  compact?: boolean;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "group relative flex items-center gap-3 rounded-md transition-colors",
        compact
          ? "px-3 py-1.5 text-[12px]"
          : "px-3 py-2 text-[13.5px]",
        active
          ? "bg-white/[0.07] text-sidebar-text"
          : compact
          ? "text-sidebar-muted/80 hover:bg-white/[0.03] hover:text-sidebar-muted"
          : "text-sidebar-muted hover:bg-white/[0.04] hover:text-sidebar-text"
      )}
    >
      {/* PRD spec — 2px primary-blue left border on active */}
      <span
        aria-hidden
        className={clsx(
          "absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r-full transition-colors",
          active ? "bg-primary" : "bg-transparent"
        )}
      />
      <Icon
        className={clsx(
          "shrink-0 transition-colors",
          compact ? "h-[13px] w-[13px]" : "h-[15px] w-[15px]",
          active
            ? "text-sidebar-text"
            : "text-sidebar-muted group-hover:text-sidebar-text"
        )}
        strokeWidth={1.75}
      />
      <span className="truncate">{item.label}</span>
      {status && (
        <span className="ml-auto inline-flex h-3 w-3 items-center justify-center">
          <StageDot status={status} />
        </span>
      )}
    </Link>
  );
}

export function Sidebar() {
  const pathname = usePathname();
  const [okrOpen, setOkrOpen] = useState(false);
  const [lens, setLens] = useState(() => ({ name: "", north: "", okrs: [] as ReturnType<typeof readSprintOkrLens>["okrs"] }));
  const [projectName, setProjectName] = useState<string>("");

  const refresh = useCallback(() => setLens(readSprintOkrLens()), []);
  const refreshProject = useCallback(
    () => setProjectName(readActiveProjectName()),
    [],
  );

  useEffect(() => {
    refresh();
    refreshProject();
  }, [refresh, refreshProject]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.addEventListener(SPRINT_CONTEXT_EVENT, refresh);
    window.addEventListener(PROJECT_CONTEXT_EVENT, refreshProject);
    window.addEventListener("storage", refreshProject);
    return () => {
      window.removeEventListener(SPRINT_CONTEXT_EVENT, refresh);
      window.removeEventListener(PROJECT_CONTEXT_EVENT, refreshProject);
      window.removeEventListener("storage", refreshProject);
    };
  }, [refresh, refreshProject]);

  const settingsActive = pathname.startsWith("/settings");

  // Stage status — minimum-viable inference from currently-known client state.
  // Backend ground-truth status will replace this in a follow-up. For now:
  //   • upload     — completed if a sprint exists (sprint creation requires an upload)
  //   • synthesis  — started once a sprint exists, completed when north star/OKRs set
  //   • features   — current route active means started
  //   • everything else — pending unless current route
  const hasSprint = Boolean(lens.name);
  const hasOkrs = lens.okrs.length > 0 || Boolean(lens.north);

  function statusFor(href: string): StageStatus {
    const isCurrent = pathname === href || pathname.startsWith(`${href}/`);
    if (href === "/upload") return hasSprint ? "completed" : isCurrent ? "started" : "pending";
    if (href === "/synthesis")
      return hasOkrs ? "completed" : hasSprint ? "started" : isCurrent ? "started" : "pending";
    if (isCurrent) return "started";
    return "pending";
  }

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col bg-sidebar-bg">
      {/* Cockpit header: brand + project, always visible */}
      <div className="shrink-0 border-b border-white/[0.06] px-4 pb-3 pt-4">
        <div className="mb-3 flex items-center gap-2.5">
          <div
            aria-hidden
            className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-white/15 to-white/5 ring-1 ring-inset ring-white/10"
          >
            <span className="font-serif text-base font-semibold text-sidebar-text">
              L
            </span>
          </div>
          <div className="min-w-0">
            <p className="font-serif text-[14px] font-medium leading-tight tracking-tight text-sidebar-text">
              Lumen
            </p>
            <p className="text-[10.5px] leading-tight text-sidebar-muted">
              Product copilot
            </p>
          </div>
        </div>

        <Link
          href="/projects"
          className="group mb-1.5 flex w-full items-center gap-2 rounded-md border border-white/[0.06] bg-white/[0.03] px-2.5 py-2 text-left transition-colors hover:border-white/[0.1] hover:bg-white/[0.06]"
          aria-label="Switch project"
        >
          <span
            aria-hidden
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-[11px] font-semibold uppercase text-sidebar-text"
          >
            {projectName ? projectName.charAt(0) : "·"}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[9.5px] uppercase tracking-[0.14em] text-sidebar-muted/80">
              Project
            </span>
            <span className="block truncate text-[12.5px] font-medium text-sidebar-text">
              {projectName || (
                <span className="text-sidebar-muted">No project selected</span>
              )}
            </span>
          </span>
          <ChevronsUpDown
            className="h-3.5 w-3.5 shrink-0 text-sidebar-muted transition-colors group-hover:text-sidebar-text"
            strokeWidth={1.75}
          />
        </Link>
      </div>

      {/* Main nav — staged journey */}
      <nav className="mt-2 flex-1 overflow-y-auto px-2.5 pb-2">
        {navGroups.map((group) => (
          <div key={group.id} className="mb-3">
            <p className="px-3 pb-1 pt-2 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-sidebar-muted/70">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.href}>
                  <NavLink
                    item={item}
                    active={isActiveLink(pathname, item)}
                    status={statusFor(item.href)}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}

        {/* OKR lens — collapsible sub-section, sits under the staged journey */}
        <div className="mt-1 px-1">
          <button
            type="button"
            onClick={() => setOkrOpen((p) => !p)}
            aria-expanded={okrOpen}
            className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[11.5px] text-sidebar-muted transition-colors hover:bg-white/[0.04] hover:text-sidebar-text"
          >
            <span className="flex items-center gap-2">
              <Target className="h-[13px] w-[13px]" strokeWidth={1.75} />
              <span className="font-medium">OKR lens</span>
              {hasOkrs && (
                <span className="rounded-full bg-white/[0.06] px-1.5 py-0 text-[10px] font-mono text-sidebar-muted">
                  {lens.okrs.length || 1}
                </span>
              )}
            </span>
            {okrOpen ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>

          {okrOpen && (
            <div className="mt-1.5 rounded-md border border-white/[0.06] bg-white/[0.03] p-2.5 text-[11.5px] leading-relaxed">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-sidebar-muted/80">
                North star
              </p>
              <p className="mt-1 text-sidebar-text">
                {lens.north || (
                  <span className="text-sidebar-muted">
                    Set when you create a sprint.
                  </span>
                )}
              </p>

              {lens.okrs.length > 0 && (
                <>
                  <p className="mt-2.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-sidebar-muted/80">
                    Key results
                  </p>
                  <ul className="mt-1 space-y-1.5">
                    {lens.okrs.map((o, i) => (
                      <li key={i} className="leading-snug">
                        <p className="text-sidebar-text">{o.key_result}</p>
                        {o.target && (
                          <p className="text-[10.5px] text-sidebar-muted">
                            Target · {o.target}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>
      </nav>

      {/* Settings — visually de-emphasized at the bottom */}
      <div className="shrink-0 border-t border-white/[0.06] px-2.5 py-2">
        <p className="px-3 pb-0.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-sidebar-muted/60">
          Settings
        </p>
        <ul className="space-y-0">
          {settingsItems.map((item) => (
            <li key={item.href}>
              <NavLink
                item={item}
                active={isActiveLink(pathname, item)}
                compact
              />
            </li>
          ))}
        </ul>

        {settingsActive && pathname === "/settings" && (
          <p className="mt-1 px-3 text-[10.5px] text-sidebar-muted">
            Pick a settings section above.
          </p>
        )}
      </div>
    </aside>
  );
}
