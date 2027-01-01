import { sanitizeHtml } from "./sanitize-html";

describe("sanitizeHtml", () => {
  it("keeps allowed text markup and escapes text", () => {
    expect(sanitizeHtml('<p class="note">Open <strong>9–18</strong> &amp; Sat <em>10–14</em></p>')).toBe('<p class="note">Open <strong>9–18</strong> &amp; Sat <em>10–14</em></p>');
    expect(sanitizeHtml("1 < 2 > 0 & so on")).toBe("1 &lt; 2 &gt; 0 &amp; so on");
  });

  it("removes scripts, styles and other dangerous elements with their content", () => {
    const out = sanitizeHtml('<p>Hi<script>alert(1)</script><style>p{}</style><svg onload="x()"><circle/></svg><object data="x"></object> there</p>');
    expect(out).toBe("<p>Hi there</p>");
    expect(sanitizeHtml("<SCRIPT>alert(1)</SCRIPT >ok")).toBe("ok");
    expect(sanitizeHtml("<template><img src=x onerror=alert(1)></template>safe")).toBe("safe");
  });

  it("drops event handlers, style and unknown attributes", () => {
    expect(sanitizeHtml('<p onclick="steal()" style="color:red" data-x="1" title="Hours">x</p>')).toBe('<p title="Hours">x</p>');
    expect(sanitizeHtml('<img src="/a.jpg" alt="Shop front" onerror="x()">')).toBe('<img src="/a.jpg" alt="Shop front" loading="lazy" decoding="async">');
  });

  it("rejects unsafe URLs, also hidden behind entities and control characters", () => {
    expect(sanitizeHtml('<a href="javascript:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeHtml('<a href="jav&#x61;script:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeHtml('<a href="javascript&colon;alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeHtml('<a href="java&Tab;script:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(sanitizeHtml('<a href=" data:text/html,<b>">x</a>')).toBe("<a>x</a>");
    expect(sanitizeHtml('<img src="data:image/svg+xml,<svg onload=alert(1)>" alt="x">')).toBe('<img alt="x" loading="lazy" decoding="async">');
    expect(sanitizeHtml('<a href="&unknown;javascript:x">x</a>')).toBe("<a>x</a>");
  });

  it("new-tab links get rel noopener; other targets are dropped", () => {
    expect(sanitizeHtml('<a href="https://example.com" target="_blank" rel="opener">x</a>')).toBe('<a href="https://example.com" target="_blank" rel="noopener noreferrer">x</a>');
    expect(sanitizeHtml('<a href="/x" target="_top">x</a>')).toBe('<a href="/x">x</a>');
  });

  it("strips unknown tags but keeps their text, and balances tags", () => {
    expect(sanitizeHtml("<form action=/x><input name=a><button>Send</button></form>")).toBe("Send");
    expect(sanitizeHtml("<p><strong>open<p>next")).toBe("<p><strong>open<p>next</p></strong></p>");
    expect(sanitizeHtml("</div>text</em>")).toBe("text");
  });

  it("removes comments, doctype and broken tags", () => {
    expect(sanitizeHtml("<!-- <script>x</script> --><!doctype html><p>a</p>")).toBe("<p>a</p>");
    expect(sanitizeHtml('<p>a</p><a href="x')).toBe("<p>a</p>");
    expect(sanitizeHtml("<scr<script>ipt>alert(1)</script>")).toBe("ipt&gt;alert(1)"); // inert text
    expect(sanitizeHtml("a <3 b")).toBe("a &lt;3 b");
  });

  it("escapes attribute values", () => {
    expect(sanitizeHtml(`<abbr title='"><script>x</script>'>KDV</abbr>`)).toBe('<abbr title="&quot;&gt;&lt;script&gt;x&lt;/script&gt;">KDV</abbr>');
  });

  it("iframes: removed by default; allowed https hosts are kept, sandboxed and lazy", () => {
    const html = '<iframe src="https://calendly.com/example/visit" title="Book a visit" onload="x()">fallback</iframe><p>after</p>';
    expect(sanitizeHtml(html)).toBe("<p>after</p>");
    const out = sanitizeHtml(html, { allowIframeHosts: ["calendly.com"] });
    expect(out).toBe(
      '<iframe src="https://calendly.com/example/visit" title="Book a visit" sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe><p>after</p>',
    );
    expect(sanitizeHtml('<iframe src="https://evil.example/calendly.com"></iframe>', { allowIframeHosts: ["calendly.com"] })).toBe("");
    expect(sanitizeHtml('<iframe src="http://calendly.com/x"></iframe>', { allowIframeHosts: ["calendly.com"] })).toBe("");
    expect(sanitizeHtml('<iframe src="https://notcalendly.com/x"></iframe>', { allowIframeHosts: ["calendly.com"] })).toBe("");
  });

  it("numeric attributes must be numbers", () => {
    expect(sanitizeHtml('<table><tr><td colspan="2" rowspan="x">a</td></tr></table>')).toBe('<table><tr><td colspan="2">a</td></tr></table>');
  });
});
