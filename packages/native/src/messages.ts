// The few strings the kit says itself. English and Turkish; override any of them on the provider.

export interface Messages {
  clear: string;
  dismiss: string;
  loading: string;
  optional: string;
  /** `{label}` is the badge text. */
  remove: string;
  emptyFirstUse: string;
  emptyNoResults: string;
  emptyError: string;
  emptyForbidden: string;
  emptyDone: string;
  retry: string;
}

export const en: Messages = {
  clear: "Clear",
  dismiss: "Dismiss",
  loading: "Loading…",
  optional: "(optional)",
  remove: "Remove {label}",
  emptyFirstUse: "Nothing here yet",
  emptyNoResults: "No results match your filters",
  emptyError: "Something went wrong",
  emptyForbidden: "You don't have access to this page",
  emptyDone: "You're all caught up",
  retry: "Try again",
};

export const tr: Messages = {
  clear: "Temizle",
  dismiss: "Kapat",
  loading: "Yükleniyor…",
  optional: "(isteğe bağlı)",
  remove: "{label} kaldır",
  emptyFirstUse: "Henüz bir şey yok",
  emptyNoResults: "Filtrelerinize uyan sonuç yok",
  emptyError: "Bir şeyler ters gitti",
  emptyForbidden: "Bu sayfaya erişim izniniz yok",
  emptyDone: "Hepsi tamam",
  retry: "Tekrar dene",
};

export const messagesFor = (locale: string): Messages => (locale.toLowerCase().split(/[-_]/)[0] === "tr" ? tr : en);
