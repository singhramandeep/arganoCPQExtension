// Pick-list data for "Insert Example" and "Search Docs" (bundled examples and topic guides).

export interface Example {
  kind: string;
  returnType: string;
  params: { name: string; type: string }[];
  tags: string[];
  code: string;
}

export interface ExampleItem {
  label: string;
  description: string;
  detail: string;
  index: number;
}

export interface Topic {
  file: string;
  title: string;
  tags: string[];
  text: string;
}

export function parseTopic(file: string, text: string): Topic {
  const heading = /^#\s+(.+)$/m.exec(text);
  const tags = /^tags:\s*(.*)$/m.exec(text);
  const fallback = file.replace(/\.md$/, "").replace(/^\d+-/, "").replace(/-/g, " ");
  return { file, title: heading?.[1].trim() ?? fallback, tags: tags === null ? [] : tags[1].split(/\s+/).filter((t) => t !== ""), text };
}

export function exampleItems(examples: readonly Example[]): ExampleItem[] {
  return examples.map((example, index) => {
    const params = example.params.length === 0 ? "" : ` (${example.params.map((p) => p.name).join(", ")})`;
    const firstLine = example.code.split(/\r?\n/).find((line) => line.trim() !== "") ?? "";
    return {
      label: `${example.kind}: returns ${example.returnType}${params}`,
      description: example.tags.join(", "),
      detail: firstLine.trim().slice(0, 120),
      index,
    };
  });
}
