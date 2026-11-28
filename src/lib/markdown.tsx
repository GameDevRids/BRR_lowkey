import type { ReactNode } from "react";

// A tiny Markdown renderer for our own legal drafts: headings, paragraphs,
// bullet lists, tables and **bold**. It builds React elements from text, so it
// can never inject HTML.

function inline(text: string, key: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong> : part,
  );
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const k = `b${i}`;
    if (!line.trim()) {
      i++;
    } else if (line.startsWith("# ")) {
      out.push(<h1 key={k} className="text-[34px]">{inline(line.slice(2), k)}</h1>);
      i++;
    } else if (line.startsWith("## ")) {
      out.push(<h2 key={k} className="mt-3 text-[22px]">{inline(line.slice(3), k)}</h2>);
      i++;
    } else if (line.startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith("- ")) items.push(lines[i++].slice(2));
      out.push(
        <ul key={k} className="ml-5 list-disc space-y-1">
          {items.map((t, j) => (
            <li key={j}>{inline(t, `${k}-${j}`)}</li>
          ))}
        </ul>,
      );
    } else if (line.startsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].startsWith("|")) rows.push(lines[i++]);
      const [head, , ...body] = rows;
      out.push(
        <div key={k} className="-mx-1 overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>
                {cells(head).map((c, j) => (
                  <th key={j} className="border-b border-line p-1.5 text-left">
                    {inline(c, `${k}-h${j}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri}>
                  {cells(r).map((c, j) => (
                    <td key={j} className="border-b border-line/50 p-1.5 align-top">
                      {inline(c, `${k}-${ri}-${j}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^(#|- |\|)/.test(lines[i])) para.push(lines[i++]);
      out.push(<p key={k}>{inline(para.join(" "), k)}</p>);
    }
  }
  return <div className="flex flex-col gap-3 leading-relaxed">{out}</div>;
}
