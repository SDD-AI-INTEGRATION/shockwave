export type PaperBlock =
  | { kind: "heading" | "subheading" | "paragraph"; text: string }
  | { kind: "bullets" | "numbered"; items: string[] };

export function paperBlocks(text: string): PaperBlock[] {
  const blocks: PaperBlock[] = [];
  for (const line of text.split(/\r?\n/)) {
    const value = line.trim();
    if (!value) continue;
    const bullet = /^-\s+(.+)$/.exec(value);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(value);
    const list = bullet || numbered;
    if (list) {
      const kind = bullet ? "bullets" : "numbered";
      const last = blocks.at(-1);
      if (last?.kind === kind) last.items.push(list[1]);
      else blocks.push({ kind, items: [list[1]] });
    } else if (/^#\s/.test(value)) {
      blocks.push({ kind: "heading", text: value.slice(1).trim() });
    } else if (/^>\s/.test(value)) {
      blocks.push({ kind: "subheading", text: value.slice(1).trim() });
    } else {
      blocks.push({ kind: "paragraph", text: value });
    }
  }
  return blocks;
}
