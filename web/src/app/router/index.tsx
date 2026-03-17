import { useEffect, useMemo, useState } from "react";
import { ProjectDetailLayout } from "../../pages/projects/ProjectDetailLayout";
import { ProjectListPage } from "../../pages/projects/ProjectListPage";
import { WorkbenchPage } from "../../pages/workbench/WorkbenchPage";
import type { AppRouteContext } from "../../lib/types";
import { AppShell } from "../layout/AppShell";

const PROJECT_TABS = new Set(["overview", "data", "rules", "analysis", "charts", "reports"]);

type RouteState =
  | { name: "workbench" }
  | { name: "projects" }
  | { name: "project-detail"; projectId: string; tab: string };

function parseHashRoute(hashValue: string): RouteState {
  const normalized = hashValue.replace(/^#/, "") || "/";
  const segments = normalized.split("/").filter(Boolean);

  if (!segments.length) {
    return { name: "workbench" };
  }

  if (segments[0] === "projects" && segments.length === 1) {
    return { name: "projects" };
  }

  if (segments[0] === "projects" && segments[1]) {
    const tab = PROJECT_TABS.has(segments[2] || "") ? (segments[2] as string) : "overview";
    return {
      name: "project-detail",
      projectId: segments[1],
      tab
    };
  }

  return { name: "workbench" };
}

export function navigateTo(hash: string) {
  window.location.hash = hash;
}

export function buildRouteContext(hash: string): AppRouteContext {
  const route = parseHashRoute(hash);

  if (route.name === "project-detail") {
    return {
      currentProjectId: route.projectId,
      currentTab: route.tab
    };
  }

  if (route.name === "projects") {
    return {
      currentProjectId: null,
      currentTab: "projects"
    };
  }

  return {
    currentProjectId: null,
    currentTab: "workbench"
  };
}

export function AppRouter() {
  const [hash, setHash] = useState(() => window.location.hash || "#/");

  useEffect(() => {
    const handleHashChange = () => {
      setHash(window.location.hash || "#/");
    };

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  const route = parseHashRoute(hash);
  const routeContext = useMemo(() => buildRouteContext(hash), [hash]);

  let page = <WorkbenchPage />;

  if (route.name === "projects") {
    page = <ProjectListPage />;
  } else if (route.name === "project-detail") {
    page = <ProjectDetailLayout projectId={route.projectId} activeTab={route.tab} />;
  }

  return <AppShell routeContext={routeContext}>{page}</AppShell>;
}
