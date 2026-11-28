import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "./markdown";

const html = (s: string) => renderToStaticMarkup(<Markdown source={s} />);

describe("Markdown", () => {
  it("renders headings, lists, tables and bold", () => {
    const out = html("# Title\n\nSome **bold** text.\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |");
    expect(out).toContain("<h1");
    expect(out).toContain("<strong>bold</strong>");
    expect(out).toContain("<li>one</li>");
    expect(out).toContain("<td");
  });

  it("never passes HTML through", () => {
    const out = html('# <img src=x onerror=alert(1)>\n\n<script>alert(1)</script> **<b>x</b>**');
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;script&gt;");
  });
});
