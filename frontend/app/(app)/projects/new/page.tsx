"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Card, CardBody } from "@/components/ui/Card";
import { FieldLabel, TextArea, TextInput } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineMessage } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import { persistActiveProject } from "@/lib/projectContext";
import type { Project } from "@/types";

export default function NewProjectPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!name.trim()) {
      setError("Project name is required.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const project = await api.post<Project>("/projects", {
        name: name.trim(),
        description: description.trim() || null,
      });
      persistActiveProject(project);
      router.push("/projects");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        // Backend says no product yet — send the user through onboarding.
        router.replace("/onboarding");
        return;
      }
      setError(
        err instanceof Error ? err.message : "Could not create project",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl">
      <PageHeader
        eyebrow="New project"
        title="Create a project"
        description="Projects bundle one product release line — each project owns its sprints, signals, and artifacts. Product context is shared across all your projects."
      />

      <Card>
        <CardBody>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <FieldLabel htmlFor="project-name" required>
                Project name
              </FieldLabel>
              <TextInput
                id="project-name"
                placeholder="e.g. Q4 Onboarding Revamp"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div>
              <FieldLabel
                htmlFor="project-description"
                hint="Optional · 1–2 sentences"
              >
                Description
              </FieldLabel>
              <TextArea
                id="project-description"
                placeholder="What this project will tackle. Lumen uses this as light context."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
              />
            </div>

            {error && <InlineMessage tone="danger">{error}</InlineMessage>}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                iconLeft={<ArrowLeft className="h-3.5 w-3.5" />}
                onClick={() => router.push("/projects")}
              >
                Back to projects
              </Button>
              <Button
                type="submit"
                variant="primary"
                isLoading={submitting}
                iconRight={
                  !submitting ? <ArrowRight className="h-3.5 w-3.5" /> : undefined
                }
              >
                {submitting ? "Creating…" : "Create project"}
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  );
}
