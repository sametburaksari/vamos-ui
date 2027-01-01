// UI strings of the builder core: navigation labels, error codes and emails. English is the
// default; Turkish ships alongside. A UI shows `messages[locale].errors[code]` for API errors.

import type { ErrorCode } from "./errors";

export interface EmailText {
  subject: string;
  /** Plain-text body. `{site}`, `{name}`, `{inviter}`, `{link}`, `{hours}`, `{days}` are filled in. */
  body: string;
}

export interface BuilderMessages {
  nav: Record<"dashboard" | "pages" | "library" | "menus" | "media" | "redirects" | "users" | "settings" | "audit", string>;
  errors: Record<ErrorCode, string>;
  email: { reset: EmailText; invite: EmailText; passwordChanged: EmailText };
}

export const en: BuilderMessages = {
  nav: { dashboard: "Dashboard", pages: "Pages", library: "Sections", menus: "Menus", media: "Media", redirects: "Redirects", users: "Users", settings: "Settings", audit: "Activity" },
  errors: {
    bad_request: "The request could not be understood.",
    validation_failed: "Some fields are not valid.",
    invalid_token: "This link is invalid or has expired.",
    unauthorized: "Please sign in.",
    forbidden: "You do not have permission to do this.",
    csrf: "The request was blocked for security reasons. Reload the page and try again.",
    not_found: "Not found.",
    method_not_allowed: "This action is not supported here.",
    conflict: "Someone else changed this. Reload to see the latest version.",
    slug_taken: "This address is already used by another page.",
    email_taken: "A user with this email already exists.",
    setup_done: "The site is already set up.",
    payload_too_large: "The file or page is too large.",
    unsupported_media_type: "This file type is not allowed.",
    rate_limited: "Too many attempts. Wait a few minutes and try again.",
    internal: "Something went wrong on the server.",
  },
  email: {
    reset: {
      subject: "Reset your password for {site}",
      body: "Hello {name},\n\nSomeone asked to reset the password of your {site} account. Open this link within {hours} hour(s) to choose a new password:\n\n{link}\n\nIf this was not you, ignore this email; your password stays the same.",
    },
    invite: {
      subject: "{inviter} invited you to edit {site}",
      body: "Hello {name},\n\n{inviter} invited you to the {site} admin. Open this link within {days} day(s) to set your password:\n\n{link}",
    },
    passwordChanged: {
      subject: "Your {site} password was changed",
      body: "Hello {name},\n\nThe password of your {site} account was just changed and every other session was signed out. If this was not you, reset your password now.",
    },
  },
};

export const tr: BuilderMessages = {
  nav: { dashboard: "Özet", pages: "Sayfalar", library: "Bölümler", menus: "Menüler", media: "Medya", redirects: "Yönlendirmeler", users: "Kullanıcılar", settings: "Ayarlar", audit: "Etkinlik" },
  errors: {
    bad_request: "İstek anlaşılamadı.",
    validation_failed: "Bazı alanlar geçerli değil.",
    invalid_token: "Bu bağlantı geçersiz ya da süresi dolmuş.",
    unauthorized: "Lütfen giriş yapın.",
    forbidden: "Bu işlem için yetkiniz yok.",
    csrf: "İstek güvenlik nedeniyle engellendi. Sayfayı yenileyip tekrar deneyin.",
    not_found: "Bulunamadı.",
    method_not_allowed: "Bu işlem burada desteklenmiyor.",
    conflict: "Bu kayıt başka biri tarafından değiştirildi. Son hâlini görmek için yenileyin.",
    slug_taken: "Bu adres başka bir sayfada kullanılıyor.",
    email_taken: "Bu e-posta adresiyle bir kullanıcı zaten var.",
    setup_done: "Site kurulumu zaten yapılmış.",
    payload_too_large: "Dosya ya da sayfa çok büyük.",
    unsupported_media_type: "Bu dosya türüne izin verilmiyor.",
    rate_limited: "Çok fazla deneme yapıldı. Birkaç dakika bekleyip tekrar deneyin.",
    internal: "Sunucuda bir sorun oluştu.",
  },
  email: {
    reset: {
      subject: "{site} şifrenizi sıfırlayın",
      body: "Merhaba {name},\n\n{site} hesabınızın şifresini sıfırlama isteği aldık. Yeni şifrenizi belirlemek için bu bağlantıyı {hours} saat içinde açın:\n\n{link}\n\nBu isteği siz yapmadıysanız bu e-postayı yok sayın; şifreniz değişmez.",
    },
    invite: {
      subject: "{inviter} sizi {site} yönetimine davet etti",
      body: "Merhaba {name},\n\n{inviter} sizi {site} yönetim paneline davet etti. Şifrenizi belirlemek için bu bağlantıyı {days} gün içinde açın:\n\n{link}",
    },
    passwordChanged: {
      subject: "{site} şifreniz değiştirildi",
      body: "Merhaba {name},\n\n{site} hesabınızın şifresi az önce değiştirildi ve diğer tüm oturumlar kapatıldı. Bunu siz yapmadıysanız hemen şifrenizi sıfırlayın.",
    },
  },
};

export const builderMessages: Record<string, BuilderMessages> = { en, tr };

export function messagesFor(locale: string | undefined): BuilderMessages {
  const base = (locale ?? "en").split("-")[0]!.toLowerCase();
  return builderMessages[base] ?? en;
}

/** Fills `{key}` placeholders. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
