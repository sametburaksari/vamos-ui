// Core screens by route name. Public (auth) screens and the editor are wired in app.tsx.
import type * as React from "react";
import type { CoreRouteName } from "../router";
import { DashboardScreen } from "./dashboard";
import { PagesScreen } from "./pages";

export const CORE_SCREENS: Partial<Record<CoreRouteName, React.ComponentType>> = {
  dashboard: DashboardScreen,
  pages: PagesScreen,
};
