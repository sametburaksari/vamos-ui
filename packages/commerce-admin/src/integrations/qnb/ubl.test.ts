import { describe, expect, it } from "vitest";
import { amountInWords, earsivUbl, unitCode, UblValidationError, ublTotals, type UblInput, type UblLine, type UblParty } from "./ubl";
import { ANONYMOUS_TCKN, buyerParty, buyerProblems, linesFromQuote } from "./order";
import { quoteFromLines } from "../shared/money";

// Fictional parties only.
const SELLER: UblParty = {
  id: "1234567890",
  idType: "VKN",
  name: "Örnek Seramik Atölyesi Ltd. Şti.",
  taxOffice: "Merkez",
  address: { street: "Deneme Cad.", buildingNo: "1", district: "Odunpazarı", city: "Eskişehir", zip: "26000" },
  email: "fatura@example.com",
};
const COMPANY: UblParty = {
  id: "9876543210",
  idType: "VKN",
  name: "Deneme & Ortakları <Ticaret> A.Ş.",
  taxOffice: "Yenimahalle",
  address: { street: 'Test Sk. "No" 5', district: "Yenimahalle", city: "Ankara" },
  email: "muhasebe@example.org",
};
const PERSON: UblParty = { id: "10000000146", idType: "TCKN", firstName: "Deniz", lastName: "Örnek", address: { district: "Merkez", city: "Bolu" }, email: "deniz@example.net" };

function input(extra: Partial<UblInput>): UblInput {
  return { number: "ABC2026000000051", ettn: "F47AC10B-58CC-4372-A567-0E02B2C3D479", date: "2026-12-07", time: "14:30:00", currency: "TRY", seller: SELLER, buyer: COMPANY, lines: [], delivery: "ELEKTRONIK", ...extra };
}

function blocks(xml: string, name: string): string[] {
  return [...xml.matchAll(new RegExp(`<${name}>[\\s\\S]*?</${name}>`, "g"))].map((m) => m[0]);
}
const value = (src: string, name: string) => Number(new RegExp(`<cbc:${name} currencyID="[A-Z]{3}">([0-9.]+)</cbc:${name}>`).exec(src)![1]);
const sum = (a: number[]) => Math.round(a.reduce((t, x) => t + x, 0) * 100) / 100;

/** The XML agrees with itself: TaxTotal ↔ lines ↔ LegalMonetaryTotal (ported from the source test). */
function assertConsistent(xml: string) {
  const lines = blocks(xml, "cac:InvoiceLine");
  const head = xml.slice(0, xml.indexOf("<cac:InvoiceLine>"));
  const tax = blocks(head, "cac:TaxTotal")[0]!;
  const lmt = blocks(head, "cac:LegalMonetaryTotal")[0]!;
  const lineNet = lines.map((l) => value(l, "LineExtensionAmount"));
  const lineVat = lines.map((l) => value(blocks(l, "cac:TaxTotal")[0]!, "TaxAmount"));
  const lineDiscount = lines.map((l) => (l.includes("<cac:AllowanceCharge>") ? value(l, "Amount") : 0));
  expect(value(tax, "TaxAmount")).toBe(sum(lineVat));
  expect(value(lmt, "TaxExclusiveAmount")).toBe(sum(lineNet));
  expect(value(lmt, "AllowanceTotalAmount")).toBe(sum(lineDiscount));
  expect(Math.round((value(lmt, "LineExtensionAmount") - value(lmt, "AllowanceTotalAmount")) * 100) / 100).toBe(value(lmt, "TaxExclusiveAmount"));
  expect(value(lmt, "TaxInclusiveAmount")).toBe(Math.round((value(lmt, "TaxExclusiveAmount") + value(tax, "TaxAmount")) * 100) / 100);
  expect(value(lmt, "PayableAmount")).toBe(value(lmt, "TaxInclusiveAmount"));
}

describe("unitCode", () => {
  it("maps store units to UN/ECE Rec 20", () => {
    expect(unitCode("adet")).toBe("C62");
    expect(unitCode("Saat")).toBe("HUR");
    expect(unitCode("gün")).toBe("DAY");
    expect(unitCode("m²")).toBe("MTK");
    expect(unitCode("KGM")).toBe("KGM");
    expect(unitCode("whatever")).toBe("C62");
    expect(unitCode(undefined)).toBe("C62");
  });
});

describe("amountInWords", () => {
  it("writes Turkish amounts like the GİB note", () => {
    expect(amountInWords(125010, "TRY")).toBe("YalnızBinİkiYüzElliTürkLirasıOnKuruş");
    expect(amountInWords(100000, "TRY")).toBe("YalnızBinTürkLirası");
    expect(amountInWords(0, "TRY")).toBe("YalnızSıfırTürkLirası");
    expect(amountInWords(45, "TRY")).toBe("YalnızKırkBeşKuruş");
    expect(amountInWords(200000099, "USD")).toBe("YalnızİkiMilyonAmerikanDolarıDoksanDokuzSent");
  });
});

describe("earsivUbl", () => {
  const lines: UblLine[] = [
    { name: "Seramik kupa", quantity: 2, unit: "adet", gross: 50000, discount: 5000, vatRate: 20, vat: 9000 },
    { name: "Katalog", quantity: 7, unit: "adet", gross: 60025, discount: 0, vatRate: 10, vat: 6003 },
    { name: "Ekmek", quantity: 12, unit: "kg", gross: 39996, discount: 0, vatRate: 1, vat: 400 },
    { name: "Kitap", quantity: 2, gross: 49980, discount: 0, vatRate: 0, vat: 0 },
  ];

  it("builds a consistent multi-rate invoice", () => {
    const { xml, totals } = earsivUbl(input({ lines }));
    expect(xml).toContain("<cbc:ProfileID>EARSIVFATURA</cbc:ProfileID>");
    expect(xml).toContain("<cbc:CustomizationID>TR1.2</cbc:CustomizationID>");
    expect(xml).toContain("<cbc:InvoiceTypeCode>SATIS</cbc:InvoiceTypeCode>");
    expect(xml).toContain("<cbc:Note>Gönderim Şekli: ELEKTRONIK</cbc:Note>");
    expect(xml).toContain("<cbc:DocumentType>ELEKTRONIK</cbc:DocumentType>");
    expect(xml).toContain("<cbc:TaxExemptionReasonCode>351</cbc:TaxExemptionReasonCode>");
    expect(xml).toContain('<cbc:InvoicedQuantity unitCode="KGM">12</cbc:InvoicedQuantity>');
    expect(xml).toContain("Deneme &amp; Ortakları &lt;Ticaret&gt; A.Ş.");
    expect(totals.vatByRate.map((r) => r.rate)).toEqual([20, 10, 1, 0]);
    expect(totals.payable).toBe(totals.taxable + totals.vat);
    assertConsistent(xml);
  });

  it("writes a TCKN buyer as a person", () => {
    const { xml } = earsivUbl(input({ buyer: PERSON, lines: lines.slice(0, 1) }));
    expect(xml).toContain('<cbc:ID schemeID="TCKN">10000000146</cbc:ID>');
    expect(xml).toContain("<cac:Person><cbc:FirstName>Deniz</cbc:FirstName><cbc:FamilyName>Örnek</cbc:FamilyName></cac:Person>");
    expect(blocks(xml, "cac:AccountingCustomerParty")[0]).not.toContain("<cac:PartyName>");
  });

  it("adds the exchange rate for foreign currency", () => {
    const { xml } = earsivUbl(input({ currency: "USD", exchangeRate: 34.5, lines: lines.slice(0, 1) }));
    expect(xml).toContain("<cbc:CalculationRate>34.5</cbc:CalculationRate>");
    expect(xml).toContain("Döviz Kuru: 1 USD = 34.5 TRY");
    expect(xml).toContain('currencyID="USD"');
    assertConsistent(xml);
  });

  it("lists every missing field at once", () => {
    const bad = input({ number: "X", buyer: { ...PERSON, id: "123", address: { district: "", city: "" } }, currency: "EUR", lines: [{ name: "", quantity: 0, gross: -1, discount: 0, vatRate: 20, vat: 0 }] });
    try {
      earsivUbl(bad);
      throw new Error("expected a validation error");
    } catch (e) {
      expect(e).toBeInstanceOf(UblValidationError);
      const fields = (e as UblValidationError).fields.join("|");
      for (const f of ["invoice number", "exchange rate", "buyer TCKN", "buyer city", "buyer district", "line 1 name", "line 1 quantity", "line 1 amount"]) expect(fields).toContain(f);
    }
  });
});

describe("order → invoice", () => {
  it("keeps the quote total to the kuruş, with discount and shipping lines", () => {
    const quote = quoteFromLines(
      [
        { sku: "MUG-SAND", name: "Stoneware mug · Sand", qty: 3, unit: 349_90, discount: 104_97, vatRate: 20 },
        { sku: "BOOK-1", name: "Glaze handbook", qty: 1, unit: 249_90, discount: 0, vatRate: 0 },
        { sku: "BREAD", name: "Sourdough", qty: 2, unit: 45_50, discount: 0, vatRate: 1 },
      ],
      { currency: "TRY", shipping: { amount: 79_90, vatRate: 20, label: "Cargo" } },
    );
    const lines = linesFromQuote(quote, { shippingName: "Kargo" });
    expect(lines).toHaveLength(4);
    expect(lines[3]).toMatchObject({ name: "Kargo", vatRate: 20, gross: 79_90 - 13_32, vat: 13_32 });
    const totals = ublTotals(lines);
    expect(totals.payable).toBe(quote.total);
    expect(totals.vat).toBe(quote.vat);
    const { xml } = earsivUbl(input({ lines }));
    assertConsistent(xml);
  });

  it("puts zero-VAT shipping at rate 0", () => {
    const quote = quoteFromLines([{ sku: "A", name: "A", qty: 1, unit: 100_00, discount: 0, vatRate: 20 }], { currency: "TRY", shipping: { amount: 50_00, vatRate: 0 } });
    const ship = linesFromQuote(quote).at(-1)!;
    expect(ship).toMatchObject({ vatRate: 0, vat: 0, gross: 50_00 });
  });

  it("derives buyer parties from Turkish tax ids", () => {
    const base = { name: "Deniz", surname: "Örnek", email: "deniz@example.net", phone: "+905550000000", address: "Deneme Sk. 3", city: "Bolu", district: "Merkez" };
    expect(buyerParty(base)).toMatchObject({ idType: "TCKN", id: ANONYMOUS_TCKN, firstName: "Deniz", lastName: "Örnek" });
    expect(buyerParty({ ...base, identityNumber: "10000000146" }).id).toBe("10000000146");
    expect(buyerParty({ ...base, company: { name: "Deneme Ltd.", taxNumber: "9876543210", taxOffice: "Merkez" } })).toMatchObject({ idType: "VKN", name: "Deneme Ltd.", taxOffice: "Merkez" });
    expect(buyerParty({ ...base, company: { name: "Deniz Örnek", taxNumber: "10000000146" } })).toMatchObject({ idType: "TCKN", id: "10000000146" });
    expect(buyerProblems(buyerParty({ ...base, email: "" }))).toContain("buyer e-mail (required for a TCKN buyer)");
    expect(buyerProblems(buyerParty({ ...base, district: undefined }))).toContain("buyer district");
    expect(buyerProblems(buyerParty({ ...base, district: undefined }, { fallbackDistrict: "Merkez" }))).toEqual([]);
  });
});
