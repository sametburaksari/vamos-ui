// Roles and permissions. Routes check permissions, never role names, so a site can adjust the
// map (and extensions like commerce-admin add their own permissions).

export const ROLES = ["owner", "admin", "editor", "shop_manager", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const CORE_PERMISSIONS = [
  "site.read",
  "site.write",
  "pages.read",
  "pages.write",
  "pages.publish",
  "pages.delete",
  "library.write",
  "menus.write",
  "redirects.write",
  "media.read",
  "media.write",
  "media.delete",
  "users.read",
  "users.write",
  "audit.read",
] as const;
export type CorePermission = (typeof CORE_PERMISSIONS)[number];
/** Core permissions plus extension permissions ("commerce.orders.read"). */
export type Permission = CorePermission | (string & {});

/** `*` = every permission, including ones added by extensions. */
export type PermissionMap = Record<Role, readonly Permission[]>;

const READ: Permission[] = ["site.read", "pages.read", "media.read"];

export const DEFAULT_PERMISSIONS: PermissionMap = {
  owner: ["*"],
  admin: ["*"],
  editor: [...READ, "pages.write", "pages.publish", "pages.delete", "library.write", "menus.write", "redirects.write", "media.write", "media.delete"],
  shop_manager: [...READ, "media.write"],
  viewer: READ,
};

export function isRole(v: unknown): v is Role {
  return typeof v === "string" && (ROLES as readonly string[]).includes(v);
}

/** Merges extension grants (`{ shop_manager: ["commerce.orders.read"] }`) into a permission map. */
export function extendPermissions(base: PermissionMap, grants: Partial<Record<Role, readonly Permission[]>>[]): PermissionMap {
  const out = { ...base } as Record<Role, Permission[]>;
  for (const g of grants) for (const [role, perms] of Object.entries(g) as [Role, Permission[]][]) out[role] = [...new Set([...(out[role] ?? []), ...perms])];
  return out;
}

export function permissionsOf(role: Role, map: PermissionMap = DEFAULT_PERMISSIONS): readonly Permission[] {
  return map[role] ?? [];
}

export function can(role: Role, permission: Permission, map: PermissionMap = DEFAULT_PERMISSIONS): boolean {
  const perms = permissionsOf(role, map);
  return perms.includes("*") || perms.includes(permission);
}

/** Roles a user may hand out: owners anything; admins everything but owner; others nothing. */
export function assignableRoles(role: Role): Role[] {
  if (role === "owner") return [...ROLES];
  if (role === "admin") return ROLES.filter((r) => r !== "owner");
  return [];
}
