import JSZip from "jszip";

export type OfficeBlock =
  | { type: "paragraph"; text: string; style: "title" | "heading" | "body" | "bullet" }
  | { type: "table"; rows: string[][] }
  | { type: "image"; src: string; alt: string };

export interface OfficePage {
  number: number;
  blocks: OfficeBlock[];
}

export interface OfficeDocument {
  title: string;
  format: "DOCX" | "PPTX";
  pages: OfficePage[];
}

const parseXml = (xml: string): Document => {
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  if (parsed.querySelector("parsererror")) throw new Error("This Office document contains invalid XML.");
  return parsed;
};

const descendants = (node: Document | Element, localName: string): Element[] =>
  Array.from(node.getElementsByTagNameNS("*", localName));

const mimeFor = (path: string): string => {
  const ext = path.split(".").pop()?.toLowerCase();
  return ext === "png" ? "image/png" : ext === "gif" ? "image/gif" : ext === "svg" ? "image/svg+xml" : ext === "bmp" ? "image/bmp" : "image/jpeg";
};

async function imageData(zip: JSZip, path: string): Promise<string | undefined> {
  const image = zip.file(path);
  if (!image) return undefined;
  const base64 = await image.async("base64");
  return `data:${mimeFor(path)};base64,${base64}`;
}

const resolveTarget = (base: string, target: string): string => {
  const parts = `${base}/${target}`.split("/");
  const normalized: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") normalized.pop();
    else normalized.push(part);
  }
  return normalized.join("/");
};

async function relationships(zip: JSZip, relsPath: string, base: string): Promise<Map<string, string>> {
  const file = zip.file(relsPath);
  if (!file) return new Map();
  const xml = parseXml(await file.async("text"));
  const map = new Map<string, string>();
  for (const rel of descendants(xml, "Relationship")) {
    const id = rel.getAttribute("Id");
    const target = rel.getAttribute("Target");
    if (id && target && rel.getAttribute("TargetMode") !== "External") map.set(id, resolveTarget(base, target));
  }
  return map;
}

const textOf = (node: Element): string =>
  descendants(node, "t").map((part) => part.textContent ?? "").join("").trim();

async function readDocx(zip: JSZip): Promise<OfficeDocument> {
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("The DOCX file does not contain a readable document body.");
  const xml = parseXml(await file.async("text"));
  const body = descendants(xml, "body")[0];
  if (!body) throw new Error("The DOCX document body is empty.");
  const blocks: OfficeBlock[] = [];
  const rels = await relationships(zip, "word/_rels/document.xml.rels", "word");
  for (const child of Array.from(body.children)) {
    const name = child.localName;
    if (name === "p") {
      const text = textOf(child);
      if (text) {
      const styleNode = descendants(child, "pStyle")[0];
      const styleId = styleNode?.getAttribute("w:val") ?? styleNode?.getAttributeNS("*", "val") ?? "";
      const num = descendants(child, "numPr").length > 0;
      const style = /title/i.test(styleId) ? "title" : /heading/i.test(styleId) ? "heading" : num ? "bullet" : "body";
      blocks.push({ type: "paragraph", text, style });
      }
      for (const blip of descendants(child, "blip")) {
        const rid = blip.getAttribute("r:embed") ?? blip.getAttributeNS("*", "embed");
        const target = rid ? rels.get(rid) : undefined;
        const src = target ? await imageData(zip, target) : undefined;
        if (src) blocks.push({ type: "image", src, alt: "Document image" });
      }
    } else if (name === "tbl") {
      const rows = descendants(child, "tr").map((row) =>
        descendants(row, "tc").map((cell) => descendants(cell, "p").map(textOf).filter(Boolean).join(" ")),
      );
      if (rows.length) blocks.push({ type: "table", rows });
    }
  }
  if (!blocks.length) throw new Error("No readable text was found in this DOCX file.");
  return { title: "Word document", format: "DOCX", pages: [{ number: 1, blocks }] };
}

async function readPptx(zip: JSZip): Promise<OfficeDocument> {
  const names = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)/)?.[1]) - Number(b.match(/slide(\d+)/)?.[1]));
  if (!names.length) throw new Error("The PPTX file does not contain any slides.");
  const pages: OfficePage[] = [];
  for (let index = 0; index < names.length; index += 1) {
    const xml = parseXml(await zip.file(names[index])!.async("text"));
    const blocks: OfficeBlock[] = [];
    const slideNumber = names[index].match(/slide(\d+)/)?.[1];
    const rels = await relationships(zip, `ppt/slides/_rels/slide${slideNumber}.xml.rels`, "ppt/slides");
    const shapes = descendants(xml, "sp");
    for (const shape of shapes) {
      const paragraphs = descendants(shape, "p");
      const lines = paragraphs.map((paragraph) => textOf(paragraph)).filter(Boolean);
      if (!lines.length) continue;
      const placeholder = descendants(shape, "ph")[0]?.getAttribute("type") ?? "";
      lines.forEach((text, lineIndex) => {
        blocks.push({
          type: "paragraph",
          text,
          style: placeholder === "title" || placeholder === "ctrTitle" ? "title" : lineIndex === 0 && placeholder === "subTitle" ? "heading" : "body",
        });
      });
    }
    for (const picture of descendants(xml, "pic")) {
      const blip = descendants(picture, "blip")[0];
      const rid = blip?.getAttribute("r:embed") ?? blip?.getAttributeNS("*", "embed");
      const target = rid ? rels.get(rid) : undefined;
      const src = target ? await imageData(zip, target) : undefined;
      if (src) blocks.push({ type: "image", src, alt: "Presentation image" });
    }
    // Tables are separate DrawingML graphic frames and are not included in the shape list.
    for (const table of descendants(xml, "tbl")) {
      const rows = descendants(table, "tr").map((row) => descendants(row, "tc").map(textOf));
      if (rows.length) blocks.push({ type: "table", rows });
    }
    pages.push({ number: index + 1, blocks });
  }
  return { title: "PowerPoint presentation", format: "PPTX", pages };
}

export async function parseOfficeDocument(blob: Blob, extension: "docx" | "pptx"): Promise<OfficeDocument> {
  const zip = await JSZip.loadAsync(blob);
  return extension === "docx" ? readDocx(zip) : readPptx(zip);
}
