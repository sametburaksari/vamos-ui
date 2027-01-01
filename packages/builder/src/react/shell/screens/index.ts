// Core screens by route name. Public (auth) screens and the editor are wired in app.tsx.
import type * as React from "react";
import type { CoreRouteName } from "../router";
import { AccountScreen } from "./account";
import { ActivityScreen } from "./activity";
import { DashboardScreen } from "./dashboard";
import { LibraryScreen } from "./library";
import { MediaScreen } from "./media";
import { MenusScreen } from "./menus";
import { PagesScreen } from "./pages";
import { RedirectsScreen } from "./redirects";
import { SettingsScreen } from "./settings";
import { UsersScreen } from "./users";

export const CORE_SCREENS: Partial<Record<CoreRouteName, React.ComponentType>> = {
  dashboard: DashboardScreen,
  pages: PagesScreen,
  library: LibraryScreen,
  menus: MenusScreen,
  media: MediaScreen,
  redirects: RedirectsScreen,
  users: UsersScreen,
  settings: SettingsScreen,
  activity: ActivityScreen,
  account: AccountScreen,
};
