"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, FolderPlus, Layers, Plus, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { InlineMessage } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import { persistActiveProject } from "@/lib/projectContext";
import { ensureSprintForProject } from "@/lib/sprintResolve";
import type { Project } from "@/types";

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function truncate(text: string, max = 140): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

export default function ProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const list = await api.get<Project[]>("/projects");
      setProjects(list);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to load projects";
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError(message);
    }
  }, [router]);

  useEffect(() => {
    void (async () => {
      await refresh();
    })();
  }, [refresh]);

  // Ensure an active project is set in localStorage so sidebar links
  // (Upload, Synthesis, etc.) don't bounce back here. Picks the most
  // recently created project if none is currently active.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!projects || projects.length === 0) return;
    const currentId = window.localStorage.getItem("lumen.project_id");
    const stillExists = currentId && projects.some((p) => p.id === currentId);
    if (stillExists) return;
    const target = projects[0];
    persistActiveProject(target);
    void ensureSprintForProject(target.id);
  }, [projects]);

  const handleSelect = (project: Project): void => {
    setBusyId(project.id);
    persistActiveProject(project);
    // Pre-load the active sprint (if any) into localStorage so the
    // sidebar/topbar render the sprint name immediately on the next route.
    // The /upload page itself prompts to create a sprint when none exists.
    void ensureSprintForProject(project.id).finally(() => {
      router.push("/upload");
    });
  };

  const handleDelete = async (project: Project): Promise<void> => {
    if (
      !confirm(
        `Delete "${project.name}"? This removes all sprints, signals, and artifacts under it.`,
      )
    ) {
      return;
    }
    setDeletingId(project.id);
    try {
      await api.delete(`/projects/${project.id}`);
      await refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Could not delete ${project.name}`,
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Workspace"
        title="Projects"
        description="One product per project. Each project carries its own product context, sprints, and signal corpus."
        actions={
          <Button
            variant="primary"
            iconLeft={<Plus className="h-3.5 w-3.5" />}
            onClick={() => router.push("/projects/new")}
          >
            New Project
          </Button>
        }
      />

      {error && (
        <InlineMessage tone="danger" className="mb-6">
          {error}
        </InlineMessage>
      )}

      {projects === null && !error && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="h-[148px]">
              <CardBody className="space-y-3">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-3/4" />
                <Skeleton className="h-5 w-24" />
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      {projects !== null && projects.length === 0 && (
        <EmptyState
          icon={<FolderPlus className="h-5 w-5" />}
          title="Create your first project to get started"
          description="A project anchors your product context and every sprint of discovery you run inside Lumen."
          action={
            <Link href="/projects/new">
              <Button
                variant="primary"
                size="lg"
                iconRight={<ArrowRight className="h-3.5 w-3.5" />}
              >
                New Project
              </Button>
            </Link>
          }
        />
      )}

      {projects !== null && projects.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => {
            const isBusy = busyId === project.id || deletingId === project.id;
            return (
              <li key={project.id}>
                <Card hover className="h-full">
                  <CardBody className="flex h-full flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelect(project)}
                        className="flex-1 text-left"
                        disabled={isBusy}
                      >
                        <h3 className="font-serif text-[18px] font-medium leading-tight text-heading">
                          {project.name}
                        </h3>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(project)}
                        disabled={isBusy}
                        className="shrink-0 rounded-md p-1.5 text-muted transition-colors hover:bg-danger-bg hover:text-danger-text disabled:opacity-40"
                        aria-label="Delete project"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <p className="mt-1.5 min-h-[2.5em] text-[13px] leading-relaxed text-muted">
                      {project.description ? (
                        truncate(project.description, 140)
                      ) : (
                        <span className="text-muted/70">
                          No description yet.
                        </span>
                      )}
                    </p>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <Badge tone="blue" mono>
                        <Layers className="h-3 w-3" />
                        {project.sprint_count} sprint
                        {project.sprint_count === 1 ? "" : "s"}
                      </Badge>
                      <span className="text-[11px] text-muted">
                        {formatDate(project.created_at)}
                      </span>
                    </div>

                    <div className="mt-4 pt-4 border-t border-border">
                      <button
                        type="button"
                        onClick={() => handleSelect(project)}
                        disabled={isBusy}
                        className="flex w-full items-center justify-between text-[12.5px] font-medium text-primary transition-colors hover:text-primary-h disabled:opacity-50"
                      >
                        <span>
                          {isBusy
                            ? "Opening…"
                            : project.sprint_count > 0
                            ? "Open project"
                            : "Start a sprint"}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </CardBody>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
