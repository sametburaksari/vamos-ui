/**
 * Server-rendered documents: CSV exports and printable HTML (packing slip, order receipt). Plain
 * strings, no React. Every value is escaped; CSV cells that a spreadsheet would run as a formula
 * are prefixed with an apostrophe.
 */
import { formatMoney, toDecimal } from "@vamos-ui/react/commerce";
import { getCarrier, type StoredOrder } from "@vamos-ui/react/commerce/server";

export type CsvValue = string | number | boolean | null | undefined;

/** One CSV cell: quoted when needed, formula-looking text neutralised. */
export function csvCell(v: CsvValue): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV with a UTF-8 BOM (Excel opens Turkish characters correctly) and CRLF line ends. */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvValue[])[]): string {
  return `﻿${[header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export function csvResponse(filename: string, body: string): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type Lang = "en" | "tr";

const DOC = {
  en: { packingSlip: "Packing slip", receipt: "Order summary", order: "Order", date: "Date", shipTo: "Ship to", billTo: "Bill to", item: "Item", sku: "SKU", qty: "Qty", unit: "Unit price", total: "Total", subtotal: "Subtotal", discount: "Discount", shipping: "Shipping", vat: "incl. VAT", grand: "Total", note: "Buyer note", tracking: "Tracking", refunded: "Refunded", notInvoice: "This is not a tax invoice.", taxNo: "Tax no.", taxOffice: "Tax office", print: "Print" },
  tr: { packingSlip: "Sevk irsaliyesi / paket fişi", receipt: "Sipariş özeti", order: "Sipariş", date: "Tarih", shipTo: "Teslimat adresi", billTo: "Fatura bilgileri", item: "Ürün", sku: "Stok kodu", qty: "Adet", unit: "Birim fiyat", total: "Tutar", subtotal: "Ara toplam", discount: "İndirim", shipping: "Kargo", vat: "KDV dahil", grand: "Toplam", note: "Alıcı notu", tracking: "Kargo takip", refunded: "İade edilen", notInvoice: "Bu belge fatura yerine geçmez.", taxNo: "VKN", taxOffice: "Vergi dairesi", print: "Yazdır" },
} as const;

function page(title: string, lang: Lang, body: string): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>
body{font:14px/1.5 system-ui,sans-serif;color:#111;margin:32px auto;max-width:760px;padding:0 16px}
h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #ddd;vertical-align:top}
th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#555}.num{text-align:right;font-variant-numeric:tabular-nums}.cols{display:flex;gap:32px;flex-wrap:wrap}.muted{color:#555}
.box{border:1px solid #ccc;width:18px;height:18px;display:inline-block}button{margin-top:16px}@media print{button{display:none}body{margin:0}}
</style></head><body>${body}<button type="button" onclick="window.print()">${esc(DOC[lang].print)}</button></body></html>`;
}

const address = (o: StoredOrder) => {
  const b = o.buyer;
  return [`${b.name} ${b.surname}`.trim(), b.address, [b.district, b.city].filter(Boolean).join(" / "), [b.zipCode, b.country].filter(Boolean).join(" "), b.phone].filter(Boolean).map(esc).join("<br>");
};

/** A packing slip: lines, quantities and the delivery address; no prices. */
export function packingSlipHtml(order: StoredOrder, opts: { lang?: Lang; siteName?: string; dateLocale?: string } = {}): string {
  const lang = opts.lang ?? order.locale;
  const t = DOC[lang];
  const date = new Date(order.createdAt).toLocaleDateString(opts.dateLocale ?? (lang === "tr" ? "tr-TR" : "en-GB"), { timeZone: "Europe/Istanbul" });
  const rows = order.quote.lines.map((l) => `<tr><td><span class="box"></span></td><td>${esc(l.name)}</td><td>${esc(l.sku ?? "")}</td><td class="num">${l.qty}</td></tr>`).join("");
  const tracking = order.tracking ? `<p><strong>${esc(t.tracking)}:</strong> ${esc(getCarrier(order.tracking.carrier)?.name ?? order.tracking.carrier)} ${esc(order.tracking.number)}</p>` : "";
  return page(
    `${t.packingSlip} ${order.id}`,
    lang,
    `${opts.siteName ? `<p class="muted">${esc(opts.siteName)}</p>` : ""}<h1>${esc(t.packingSlip)}</h1><p>${esc(t.order)} <strong>${esc(order.id)}</strong> · ${esc(t.date)} ${esc(date)}</p>
<div class="cols"><div><h2 style="font-size:14px">${esc(t.shipTo)}</h2><p>${address(order)}</p></div></div>${tracking}
<table><thead><tr><th></th><th>${esc(t.item)}</th><th>${esc(t.sku)}</th><th class="num">${esc(t.qty)}</th></tr></thead><tbody>${rows}</tbody></table>
${order.note ? `<p><strong>${esc(t.note)}:</strong> ${esc(order.note)}</p>` : ""}`,
  );
}

/** A printable order summary with prices and VAT (not a tax invoice: e-Arşiv comes from the invoice provider). */
export function receiptHtml(order: StoredOrder, opts: { lang?: Lang; siteName?: string } = {}): string {
  const lang = opts.lang ?? order.locale;
  const t = DOC[lang];
  const loc = lang === "tr" ? "tr-TR" : "en-GB";
  const m = (v: number) => esc(formatMoney(v, order.quote.currency, loc));
  const q = order.quote;
  const rows = q.lines.map((l) => `<tr><td>${esc(l.name)}${l.sku ? `<br><span class="muted">${esc(l.sku)}</span>` : ""}</td><td class="num">${l.qty}</td><td class="num">${m(l.unit)}</td><td class="num">${m(l.total)}</td></tr>`).join("");
  const vat = q.vat;
  const b = order.buyer;
  const company = b.company ? `<br>${esc(b.company.name)}${b.company.taxOffice ? `<br>${esc(t.taxOffice)}: ${esc(b.company.taxOffice)}` : ""}${b.company.taxNumber ? `<br>${esc(t.taxNo)}: ${esc(b.company.taxNumber)}` : ""}` : "";
  return page(
    `${t.receipt} ${order.id}`,
    lang,
    `${opts.siteName ? `<p class="muted">${esc(opts.siteName)}</p>` : ""}<h1>${esc(t.receipt)}</h1><p>${esc(t.order)} <strong>${esc(order.id)}</strong> · ${esc(t.date)} ${esc(new Date(order.createdAt).toLocaleDateString(loc, { timeZone: "Europe/Istanbul" }))}</p>
<div class="cols"><div><h2 style="font-size:14px">${esc(t.billTo)}</h2><p>${address(order)}${company}</p></div></div>
<table><thead><tr><th>${esc(t.item)}</th><th class="num">${esc(t.qty)}</th><th class="num">${esc(t.unit)}</th><th class="num">${esc(t.total)}</th></tr></thead><tbody>${rows}</tbody></table>
<table><tbody><tr><td>${esc(t.subtotal)}</td><td class="num">${m(q.subtotal)}</td></tr>${q.discount ? `<tr><td>${esc(t.discount)}${q.coupon ? ` (${esc(q.coupon.code)})` : ""}</td><td class="num">−${m(q.discount)}</td></tr>` : ""}<tr><td>${esc(t.shipping)} · ${esc(q.shippingLabel)}</td><td class="num">${m(q.shipping)}</td></tr>
<tr><th>${esc(t.grand)} <span class="muted">(${esc(t.vat)} ${m(vat)})</span></th><th class="num">${m(q.total)}</th></tr>${order.refunded ? `<tr><td>${esc(t.refunded)}</td><td class="num">−${m(order.refunded)}</td></tr>` : ""}</tbody></table>
<p class="muted">${esc(t.notInvoice)}</p>`,
  );
}

export function htmlResponse(body: string): Response {
  return new Response(body, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'", "x-frame-options": "DENY" } });
}

/** Decimal amount for CSV columns (spreadsheets sum these). */
export const csvMoney = (minor: number) => toDecimal(minor);
