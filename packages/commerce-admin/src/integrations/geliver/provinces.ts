/** Turkish provinces in licence-plate order (01 Adana … 81 Düzce): Geliver matches cities by plate code. */
const PROVINCES = [
  "Adana", "Adıyaman", "Afyonkarahisar", "Ağrı", "Amasya", "Ankara", "Antalya", "Artvin", "Aydın", "Balıkesir",
  "Bilecik", "Bingöl", "Bitlis", "Bolu", "Burdur", "Bursa", "Çanakkale", "Çankırı", "Çorum", "Denizli",
  "Diyarbakır", "Edirne", "Elazığ", "Erzincan", "Erzurum", "Eskişehir", "Gaziantep", "Giresun", "Gümüşhane", "Hakkari",
  "Hatay", "Isparta", "Mersin", "İstanbul", "İzmir", "Kars", "Kastamonu", "Kayseri", "Kırklareli", "Kırşehir",
  "Kocaeli", "Konya", "Kütahya", "Malatya", "Manisa", "Kahramanmaraş", "Mardin", "Muğla", "Muş", "Nevşehir",
  "Niğde", "Ordu", "Rize", "Sakarya", "Samsun", "Siirt", "Sinop", "Sivas", "Tekirdağ", "Tokat",
  "Trabzon", "Tunceli", "Şanlıurfa", "Uşak", "Van", "Yozgat", "Zonguldak", "Aksaray", "Bayburt", "Karaman",
  "Kırıkkale", "Batman", "Şırnak", "Bartın", "Ardahan", "Iğdır", "Yalova", "Karabük", "Kilis", "Osmaniye",
  "Düzce",
];

const fold = (s: string) =>
  s
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const BY_NAME = new Map(PROVINCES.map((p, i) => [fold(p), String(i + 1).padStart(2, "0")]));
BY_NAME.set("icel", "33");
BY_NAME.set("afyon", "03");
BY_NAME.set("maras", "46");
BY_NAME.set("urfa", "63");

/** Plate code ("34") for a province name ("İstanbul", "ISTANBUL", "istanbul") or a plate code; null when unknown. */
export function provinceCode(name: string | undefined | null): string | null {
  const s = (name ?? "").trim();
  if (/^\d{1,2}$/.test(s) && Number(s) >= 1 && Number(s) <= 81) return s.padStart(2, "0");
  return BY_NAME.get(fold(s)) ?? null;
}
