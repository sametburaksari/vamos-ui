/**
 * UBL-TR 1.2 e-Arşiv invoice XML (no dependencies), ported from Vamos OS `server/src/ebelge/ubl.ts`.
 *
 * Differences to the source: amounts come in integer minor units with VAT already computed (the
 * store's prices include VAT and its quote holds the VAT per line), so the XML totals equal the
 * order total to the kuruş; field names are English. The XML itself is unchanged:
 *
 * - ProfileID EARSIVFATURA, CustomizationID TR1.2, InvoiceTypeCode SATIS, UBLVersionID 2.1.
 * - QNB reads the delivery method from `cbc:Note` "Gönderim Şekli: ELEKTRONIK" (mandatory prefix);
 *   it is also written as AdditionalDocumentReference GONDERIM_SEKLI. UBLExtensions stay empty:
 *   QNB signs (XAdES) when it receives the document. No XSLT is embedded: QNB uses the template
 *   configured in its portal.
 * - LegalMonetaryTotal as in GİB's sample: LineExtensionAmount = gross before discounts,
 *   AllowanceTotalAmount = discounts, TaxExclusiveAmount = taxable base.
 * - 0 % VAT lines carry exemption code 351 ("KDV - İstisna Olmayan Diğer"); real exemption codes
 *   (301 …) need the ISTISNA invoice type and are out of scope.
 * - Not covered: GİB's internet-sale details (web address, payment method/date, carrier) that
 *   e-Arşiv invoices for online sales may require — add them through `notes` until verified.
 */

export interface UblAddress {
  street?: string;
  buildingNo?: string;
  /** İlçe. Required. */
  district: string;
  /** İl. Required. */
  city: string;
  zip?: string;
  /** Default "Türkiye". */
  country?: string;
}

export interface UblParty {
  /** VKN (10 digits) or TCKN (11 digits). */
  id: string;
  idType: "VKN" | "TCKN";
  /** Company title (VKN parties). */
  name?: string;
  firstName?: string;
  lastName?: string;
  taxOffice?: string;
  address: UblAddress;
  email?: string;
  phone?: string;
  web?: string;
}

export interface UblLine {
  name: string;
  quantity: number;
  /** Store unit ("adet", "kg", "saat" …) or a UN/ECE Rec 20 code; unknown → C62. */
  unit?: string;
  /** Line amount before discount, excluding VAT, minor units. */
  gross: number;
  /** Discount excluding VAT, minor units. */
  discount: number;
  vatRate: number;
  /** VAT of the line after discount, minor units. */
  vat: number;
}

export type UblCurrency = "TRY" | "USD" | "EUR" | "GBP";

export interface UblInput {
  /** 16 chars: 3-character series + year + 9-digit sequence ("ABC2026000000051"). */
  number: string;
  /** Upper-case UUID. */
  ettn: string;
  /** YYYY-MM-DD and HH:mm:ss, Istanbul time. */
  date: string;
  time: string;
  currency: UblCurrency;
  /** TRY per unit of `currency`; required unless TRY. */
  exchangeRate?: number;
  seller: UblParty;
  buyer: UblParty;
  lines: UblLine[];
  notes?: string[];
  delivery: "ELEKTRONIK" | "KAGIT";
}

export interface UblTotals {
  /** Minor units. */
  gross: number;
  discount: number;
  taxable: number;
  vatByRate: { rate: number; taxable: number; vat: number }[];
  vat: number;
  payable: number;
}

// ------------------------------------------------------------------ numbers

const money = (minor: number) => (Math.round(minor) / 100).toFixed(2);

/** At most `digits` decimals, trailing zeros dropped (at least `min`). */
function decimal(value: number, digits: number, min = 0): string {
  let s = Number(value.toFixed(digits)).toFixed(digits);
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  if (min > 0) {
    const [int, frac = ""] = s.split(".");
    s = `${int}.${frac.padEnd(min, "0")}`;
  }
  return s === "-0" ? "0" : s;
}

// ---------------------------------------------------------------------- xml

/** Drops characters XML 1.0 forbids and escapes the rest. */
export function xmlEscape(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;")
  );
}

/** Element, or nothing when the value is empty. */
function el(name: string, value: string | undefined | null, attrs = ""): string {
  if (value === undefined || value === null) return "";
  const v = String(value).trim();
  return v ? `<${name}${attrs}>${xmlEscape(v)}</${name}>` : "";
}

const amount = (name: string, minor: number, cur: string) => `<${name} currencyID="${cur}">${money(minor)}</${name}>`;

// ------------------------------------------------------- unit code (Rec 20)

const UNIT_CODES: Record<string, string> = {
  adet: "C62", ad: "C62", tane: "C62", seans: "C62", proje: "C62", dosya: "C62", islem: "C62",
  etkinlik: "C62", porsiyon: "C62", makara: "C62", donem: "C62", hizmet: "C62", lisans: "C62",
  pcs: "C62", piece: "C62", unit: "C62",
  saat: "HUR", sa: "HUR", hour: "HUR",
  dakika: "D61", dk: "D61",
  gun: "DAY", gece: "DAY", day: "DAY",
  hafta: "WEE",
  ay: "MON", month: "MON",
  yil: "ANN", year: "ANN",
  kg: "KGM", kilogram: "KGM",
  g: "GRM", gr: "GRM", gram: "GRM",
  ton: "TNE",
  m: "MTR", metre: "MTR", mt: "MTR",
  cm: "CMT", km: "KTM",
  m2: "MTK", metrekare: "MTK",
  m3: "MTQ", metrekup: "MTQ",
  lt: "LTR", l: "LTR", litre: "LTR",
  ml: "MLT",
  paket: "PA", pk: "PA",
  kutu: "BX",
  koli: "CT",
  cuval: "SA",
  set: "SET", takim: "SET",
  cift: "PR",
  kisi: "IE",
  kwh: "KWH",
};
const REC20 = new Set(Object.values(UNIT_CODES));

function unitKey(unit: string): string {
  return unit
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replace(/²/g, "2")
    .replace(/³/g, "3")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[\s.]/g, "");
}

/** UN/ECE Rec 20 code for a store unit ("adet" → C62, "saat" → HUR, "kg" → KGM); unknown → C62. */
export function unitCode(unit: string | undefined): string {
  if (!unit) return "C62";
  if (REC20.has(unit.trim().toUpperCase())) return unit.trim().toUpperCase();
  return UNIT_CODES[unitKey(unit)] ?? "C62";
}

// ---------------------------------------------------------- amount in words

const ONES = ["", "Bir", "İki", "Üç", "Dört", "Beş", "Altı", "Yedi", "Sekiz", "Dokuz"];
const TENS = ["", "On", "Yirmi", "Otuz", "Kırk", "Elli", "Altmış", "Yetmiş", "Seksen", "Doksan"];
const GROUPS = ["", "Bin", "Milyon", "Milyar", "Trilyon"];
const CURRENCY_WORDS: Record<string, [string, string]> = {
  TRY: ["TürkLirası", "Kuruş"],
  USD: ["AmerikanDoları", "Sent"],
  EUR: ["Avro", "Sent"],
  GBP: ["İngilizSterlini", "Peni"],
};

function threeDigits(n: number): string {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const o = n % 10;
  return (h === 0 ? "" : h === 1 ? "Yüz" : `${ONES[h]}Yüz`) + TENS[t] + ONES[o];
}

function numberInWords(n: number): string {
  if (n === 0) return "Sıfır";
  let s = "";
  let group = 0;
  while (n > 0) {
    const part = n % 1000;
    // 1000 is "Bin", never "BirBin".
    if (part > 0) s = (group === 1 && part === 1 ? "" : threeDigits(part)) + GROUPS[group] + s;
    n = Math.floor(n / 1000);
    group++;
  }
  return s;
}

/** The Turkish invoice note "YalnızBinİkiYüzElliTürkLirasıOnKuruş" for an amount in minor units. */
export function amountInWords(minor: number, currency: string): string {
  const [main, sub] = CURRENCY_WORDS[currency] ?? [currency, "Kuruş"];
  const abs = Math.abs(Math.round(minor));
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;
  let s = "Yalnız";
  if (whole > 0 || cents === 0) s += numberInWords(whole) + main;
  if (cents > 0) s += numberInWords(cents) + sub;
  return s;
}

// ------------------------------------------------------------------- totals

export function ublTotals(lines: readonly UblLine[]): UblTotals {
  const rates = new Map<number, { taxable: number; vat: number }>();
  let gross = 0;
  let discount = 0;
  for (const l of lines) {
    gross += l.gross;
    discount += l.discount;
    const r = rates.get(l.vatRate) ?? { taxable: 0, vat: 0 };
    r.taxable += l.gross - l.discount;
    r.vat += l.vat;
    rates.set(l.vatRate, r);
  }
  const vatByRate = [...rates.entries()].sort((a, b) => b[0] - a[0]).map(([rate, r]) => ({ rate, ...r }));
  const vat = vatByRate.reduce((s, r) => s + r.vat, 0);
  const taxable = gross - discount;
  return { gross, discount, taxable, vatByRate, vat, payable: taxable + vat };
}

// --------------------------------------------------------------- validation

const NUMBER_RE = /^[A-Z0-9]{3}20[0-9]{2}[0-9]{9}$/;
const UUID_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;

/** First/last name of a TCKN party; without them the last word of `name` is the surname. */
export function personName(p: Pick<UblParty, "firstName" | "lastName" | "name">): { first: string; last: string } | null {
  const first = p.firstName?.trim();
  const last = p.lastName?.trim();
  if (first && last) return { first, last };
  const parts = (p.name ?? [first, last].filter(Boolean).join(" ")).trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1]! };
  return null;
}

/** Missing or invalid fields of a party, as readable names ("buyer TCKN (11 digits)"). */
export function partyProblems(p: UblParty, role: string): string[] {
  const out: string[] = [];
  const id = (p.id ?? "").trim();
  if (p.idType === "VKN" && !/^[0-9]{10}$/.test(id)) out.push(`${role} VKN (10 digits)`);
  if (p.idType === "TCKN" && !/^[0-9]{11}$/.test(id)) out.push(`${role} TCKN (11 digits)`);
  if (p.idType === "VKN" && !p.name?.trim()) out.push(`${role} company name`);
  if (p.idType === "TCKN" && !personName(p)) out.push(`${role} first and last name`);
  if (!p.address?.city?.trim()) out.push(`${role} city`);
  if (!p.address?.district?.trim()) out.push(`${role} district`);
  return out;
}

export class UblValidationError extends Error {
  constructor(readonly fields: string[]) {
    super(`e-Arşiv XML: missing or invalid ${fields.join(", ")}`);
    this.name = "UblValidationError";
  }
}

function validate(g: UblInput): void {
  const h: string[] = [];
  if (!NUMBER_RE.test(g.number ?? "")) h.push("invoice number (ABC2026000000001, 16 characters)");
  if (!UUID_RE.test(g.ettn ?? "")) h.push("ETTN (upper-case UUID)");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(g.date ?? "")) h.push("date (YYYY-MM-DD)");
  if (!/^\d{2}:\d{2}:\d{2}$/.test(g.time ?? "")) h.push("time (HH:mm:ss)");
  if (!["TRY", "USD", "EUR", "GBP"].includes(g.currency)) h.push("currency");
  if (g.currency !== "TRY" && !(typeof g.exchangeRate === "number" && g.exchangeRate > 0)) h.push("exchange rate");
  if (g.delivery !== "ELEKTRONIK" && g.delivery !== "KAGIT") h.push("delivery method");
  h.push(...partyProblems(g.seller, "seller"));
  h.push(...partyProblems(g.buyer, "buyer"));
  if (!g.lines?.length) h.push("at least one line");
  g.lines?.forEach((l, i) => {
    const n = i + 1;
    if (!l.name?.trim()) h.push(`line ${n} name`);
    if (!(l.quantity > 0)) h.push(`line ${n} quantity`);
    if (!(Number.isInteger(l.gross) && l.gross >= 0)) h.push(`line ${n} amount`);
    if (!(Number.isInteger(l.discount) && l.discount >= 0 && l.discount <= l.gross)) h.push(`line ${n} discount`);
    if (!(l.vatRate >= 0 && l.vatRate <= 100)) h.push(`line ${n} VAT rate`);
    if (!(Number.isInteger(l.vat) && l.vat >= 0)) h.push(`line ${n} VAT`);
  });
  if (h.length) throw new UblValidationError(h);
}

// ------------------------------------------------------------------- pieces

function addressXml(a: UblAddress): string {
  return (
    "<cac:PostalAddress>" +
    el("cbc:StreetName", a.street) +
    el("cbc:BuildingNumber", a.buildingNo) +
    el("cbc:CitySubdivisionName", a.district) +
    el("cbc:CityName", a.city) +
    el("cbc:PostalZone", a.zip) +
    `<cac:Country>${el("cbc:Name", a.country?.trim() || "Türkiye")}</cac:Country>` +
    "</cac:PostalAddress>"
  );
}

const idXml = (p: UblParty) => `<cac:PartyIdentification>${el("cbc:ID", p.id, ` schemeID="${p.idType}"`)}</cac:PartyIdentification>`;

/** UBL PartyType order: WebsiteURI, PartyIdentification, PartyName, PostalAddress, PartyTaxScheme, Contact, Person. */
function partyXml(p: UblParty): string {
  const person = p.idType === "TCKN" ? personName(p) : null;
  const company = p.idType === "VKN" ? p.name : undefined;
  const contact = el("cbc:Telephone", p.phone) + el("cbc:ElectronicMail", p.email);
  return (
    "<cac:Party>" +
    el("cbc:WebsiteURI", p.web) +
    idXml(p) +
    (company ? `<cac:PartyName>${el("cbc:Name", company)}</cac:PartyName>` : "") +
    addressXml(p.address) +
    (p.taxOffice?.trim() ? `<cac:PartyTaxScheme><cac:TaxScheme>${el("cbc:Name", p.taxOffice)}</cac:TaxScheme></cac:PartyTaxScheme>` : "") +
    (contact ? `<cac:Contact>${contact}</cac:Contact>` : "") +
    (person ? `<cac:Person>${el("cbc:FirstName", person.first)}${el("cbc:FamilyName", person.last)}</cac:Person>` : "") +
    "</cac:Party>"
  );
}

/** Seal reference; QNB puts the XAdES signature into UBLExtensions. */
function signatureXml(seller: UblParty): string {
  return (
    "<cac:Signature>" +
    el("cbc:ID", seller.id, ' schemeID="VKN_TCKN"') +
    `<cac:SignatoryParty>${idXml(seller)}${addressXml(seller.address)}</cac:SignatoryParty>` +
    "<cac:DigitalSignatureAttachment><cac:ExternalReference><cbc:URI>#Signature</cbc:URI></cac:ExternalReference></cac:DigitalSignatureAttachment>" +
    "</cac:Signature>"
  );
}

function taxSubtotalXml(taxable: number, vat: number, rate: number, cur: string): string {
  const exemption = rate === 0 ? "<cbc:TaxExemptionReasonCode>351</cbc:TaxExemptionReasonCode><cbc:TaxExemptionReason>KDV - İstisna Olmayan Diğer</cbc:TaxExemptionReason>" : "";
  return (
    "<cac:TaxSubtotal>" +
    amount("cbc:TaxableAmount", taxable, cur) +
    amount("cbc:TaxAmount", vat, cur) +
    `<cbc:Percent>${decimal(rate, 4)}</cbc:Percent>` +
    `<cac:TaxCategory>${exemption}<cac:TaxScheme><cbc:Name>KDV</cbc:Name><cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>` +
    "</cac:TaxSubtotal>"
  );
}

function lineXml(l: UblLine, n: number, cur: string): string {
  const net = l.gross - l.discount;
  const allowance =
    l.discount > 0
      ? "<cac:AllowanceCharge>" +
        "<cbc:ChargeIndicator>false</cbc:ChargeIndicator>" +
        `<cbc:MultiplierFactorNumeric>${decimal(l.gross > 0 ? l.discount / l.gross : 0, 6)}</cbc:MultiplierFactorNumeric>` +
        amount("cbc:Amount", l.discount, cur) +
        amount("cbc:BaseAmount", l.gross, cur) +
        "</cac:AllowanceCharge>"
      : "";
  return (
    "<cac:InvoiceLine>" +
    `<cbc:ID>${n}</cbc:ID>` +
    `<cbc:InvoicedQuantity unitCode="${unitCode(l.unit)}">${decimal(l.quantity, 6)}</cbc:InvoicedQuantity>` +
    amount("cbc:LineExtensionAmount", net, cur) +
    allowance +
    `<cac:TaxTotal>${amount("cbc:TaxAmount", l.vat, cur)}${taxSubtotalXml(net, l.vat, l.vatRate, cur)}</cac:TaxTotal>` +
    `<cac:Item>${el("cbc:Name", l.name)}</cac:Item>` +
    `<cac:Price><cbc:PriceAmount currencyID="${cur}">${decimal(l.gross / 100 / l.quantity, 8, 2)}</cbc:PriceAmount></cac:Price>` +
    "</cac:InvoiceLine>"
  );
}

const NS =
  'xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" ' +
  'xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" ' +
  'xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" ' +
  'xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2" ' +
  'xmlns:ds="http://www.w3.org/2000/09/xmldsig#" ' +
  'xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" ' +
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
  'xsi:schemaLocation="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2 UBL-Invoice-2.1.xsd"';

/** The e-Arşiv invoice XML and its totals. Throws `UblValidationError` listing every missing field. */
export function earsivUbl(g: UblInput): { xml: string; totals: UblTotals } {
  validate(g);
  const cur = g.currency;
  const totals = ublTotals(g.lines);
  const notes = [`Gönderim Şekli: ${g.delivery}`, amountInWords(totals.payable, cur)];
  if (cur !== "TRY" && g.exchangeRate) {
    notes.push(`Döviz Kuru: 1 ${cur} = ${decimal(g.exchangeRate, 6)} TRY`);
    notes.push(`TL Karşılığı: ${money(totals.payable * g.exchangeRate)} TRY`);
  }
  for (const n of g.notes ?? []) if (n?.trim()) notes.push(n.trim());

  const rate =
    cur !== "TRY" && g.exchangeRate
      ? "<cac:PricingExchangeRate>" +
        `<cbc:SourceCurrencyCode>${cur}</cbc:SourceCurrencyCode>` +
        "<cbc:TargetCurrencyCode>TRY</cbc:TargetCurrencyCode>" +
        `<cbc:CalculationRate>${decimal(g.exchangeRate, 6)}</cbc:CalculationRate>` +
        `<cbc:Date>${g.date}</cbc:Date>` +
        "</cac:PricingExchangeRate>"
      : "";

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<Invoice ${NS}>` +
    "<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent/></ext:UBLExtension></ext:UBLExtensions>" +
    "<cbc:UBLVersionID>2.1</cbc:UBLVersionID>" +
    "<cbc:CustomizationID>TR1.2</cbc:CustomizationID>" +
    "<cbc:ProfileID>EARSIVFATURA</cbc:ProfileID>" +
    el("cbc:ID", g.number) +
    "<cbc:CopyIndicator>false</cbc:CopyIndicator>" +
    el("cbc:UUID", g.ettn) +
    el("cbc:IssueDate", g.date) +
    el("cbc:IssueTime", g.time) +
    "<cbc:InvoiceTypeCode>SATIS</cbc:InvoiceTypeCode>" +
    notes.map((n) => el("cbc:Note", n)).join("") +
    `<cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>` +
    `<cbc:LineCountNumeric>${g.lines.length}</cbc:LineCountNumeric>` +
    "<cac:AdditionalDocumentReference>" +
    "<cbc:ID>GONDERIM_SEKLI</cbc:ID>" +
    el("cbc:IssueDate", g.date) +
    "<cbc:DocumentTypeCode>GONDERIM_SEKLI</cbc:DocumentTypeCode>" +
    el("cbc:DocumentType", g.delivery) +
    "</cac:AdditionalDocumentReference>" +
    signatureXml(g.seller) +
    `<cac:AccountingSupplierParty>${partyXml(g.seller)}</cac:AccountingSupplierParty>` +
    `<cac:AccountingCustomerParty>${partyXml(g.buyer)}</cac:AccountingCustomerParty>` +
    rate +
    "<cac:TaxTotal>" +
    amount("cbc:TaxAmount", totals.vat, cur) +
    totals.vatByRate.map((r) => taxSubtotalXml(r.taxable, r.vat, r.rate, cur)).join("") +
    "</cac:TaxTotal>" +
    "<cac:LegalMonetaryTotal>" +
    amount("cbc:LineExtensionAmount", totals.gross, cur) +
    amount("cbc:TaxExclusiveAmount", totals.taxable, cur) +
    amount("cbc:TaxInclusiveAmount", totals.payable, cur) +
    amount("cbc:AllowanceTotalAmount", totals.discount, cur) +
    amount("cbc:PayableAmount", totals.payable, cur) +
    "</cac:LegalMonetaryTotal>" +
    g.lines.map((l, i) => lineXml(l, i + 1, cur)).join("") +
    "</Invoice>\n";

  return { xml, totals };
}
