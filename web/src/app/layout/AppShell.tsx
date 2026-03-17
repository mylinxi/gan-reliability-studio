import type { ReactNode } from "react";
import type { AppRouteContext } from "../../lib/types";
import { SidebarNav } from "./SidebarNav";
import { Topbar } from "./Topbar";
import { AssistantRail } from "./AssistantRail";

export function AppShell({ children, routeContext }: { children: ReactNode; routeContext: AppRouteContext }) {
  return (
    <div className="app-shell">
      <SidebarNav routeContext={routeContext} />
      <div className="workspace">
        <Topbar />
        <main className="workspace-grid">{children}</main>
        <AssistantRail routeContext={routeContext} />
      </div>
    </div>
  );
}
