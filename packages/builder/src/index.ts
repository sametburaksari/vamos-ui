// @vamos-ui/builder — React-free core: doc operations + history, site model, repositories over
// DataStore, media (BlobStore, upload validation, image sniffing), auth primitives, the typed admin
// API client and UI strings. Server-only pieces (admin API handler, public site helpers) live in
// `@vamos-ui/builder/server`; the Node-only filesystem blob store in `@vamos-ui/builder/node`.
// The React builder UI (`@vamos-ui/builder/react`) is a later step: it drives these APIs
// (ops return new docs → `createHistory().push`, data through `createAdminClient`).

// Doc operations
export { newBlockId, isBlockId, BLOCK_ID_RE } from "./doc/ids";
export {
  DOC_REGIONS,
  DocOpError,
  GLOBAL_SECTION_TYPE,
  globalSectionBlock,
  registryWithGlobals,
  walkDoc,
  findNode,
  getNodeAtPath,
  getContainer,
  collectIds,
  mapNode,
  slotSpecOf,
  createNode,
  insertNode,
  removeNode,
  moveNode,
  duplicateNode,
  cloneWithFreshIds,
  propPath,
  getProp,
  updateProps,
  patchProps,
  setVariant,
  setTheme,
  setAnchor,
  setHidden,
  setLabel,
  setSchedule,
  wrapNodes,
  unwrapNode,
  validateDoc,
  emptyDoc,
  type DocRegion,
  type ContainerRef,
  type NodePath,
  type NodeLocation,
  type DocOpErrorCode,
  type OpOptions,
  type DocIssue,
} from "./doc/ops";
export { createHistory, type History, type HistoryOptions, type HistorySnapshot, type PushOptions } from "./doc/history";

// Model
export * from "./model/schemas";
export { BuilderError, isBuilderError, ERROR_STATUS, type ErrorCode, type ErrorIssue } from "./errors";

// Repositories
export { COLLECTIONS, type Clock } from "./repo/collections";
export { pagesRepo, type PagesRepo, type PagesRepoOptions, type StoredPage, type PageSummary, type RevisionSummary, type WriteOptions } from "./repo/pages";
export { settingsRepo, libraryRepo, menusRepo, redirectsRepo, auditLog, expandGlobalSections, redirectId, type SettingsRepo, type LibraryRepo, type MenusRepo, type RedirectsRepo, type AuditLog } from "./repo/site";

// Media
export { memoryBlobs, assertBlobKey, BLOB_KEY_RE, DEFAULT_CACHE_CONTROL, type BlobStore, type BlobObject, type BlobPutOptions } from "./media/blobs";
export { s3Blobs, type S3BlobsOptions } from "./media/s3-blobs";
export { signRequest, presignUrl, uriEncode, amzDate, EMPTY_SHA256, type SigV4Credentials, type SigV4Options, type SignableRequest, type SignedParts } from "./media/sigv4";
export { sniffType, imageSize, EXTENSIONS, type SniffedType, type Dimensions } from "./media/sniff";
export { validateUpload, sanitizeSvg, slugify, DEFAULT_UPLOAD_TYPES, type UploadPolicy, type ValidatedUpload } from "./media/upload";
export { mediaRepo, toImageRef, type MediaRepo, type MediaRepoOptions } from "./media/media";

// Auth primitives
export { hashPassword, verifyPassword, needsRehash, parsePasswordHash, checkPassword, DEFAULT_PBKDF2_ITERATIONS, type PasswordRules } from "./auth/password";
export { ROLES, CORE_PERMISSIONS, DEFAULT_PERMISSIONS, can, permissionsOf, extendPermissions, assignableRoles, isRole, type Role, type Permission, type CorePermission, type PermissionMap } from "./auth/roles";
export { CSRF_HEADER } from "./auth/http";
export type { PublicUser, User, Session, Mailer, MailMessage } from "./auth/auth";

// Admin API client (browser-safe)
export { createAdminClient, AdminApiError, type AdminClient, type SessionInfo, type BlockInfo } from "./api/client";

// UI strings
export { en as builderEn, tr as builderTr, builderMessages, messagesFor, fill, type BuilderMessages, type EmailText } from "./i18n";
