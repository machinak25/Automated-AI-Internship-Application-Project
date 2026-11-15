import { getDocumentProxy } from "unpdf";
import { Unzip, UnzipInflate } from "fflate";
import { DOMParser } from "@xmldom/xmldom";
import { MAX_FILE_BYTES, MAX_TEXT_CHARS } from "../_shared/resume-contract.ts";

const XML_LIMIT = 1024 * 1024;
function docxParts(bytes: Uint8Array): Map<string, Uint8Array> {
  const parts = new Map<string, Uint8Array>();
  let count = 0, expanded = 0;
  const unzip = new Unzip(file => {
    if (++count > 500 || file.name.includes("..") || /vbaProject/i.test(file.name)) throw new Error("invalid_docx");
    const wanted = /^(\[Content_Types\]\.xml|word\/(document|header\d+|footer\d+)\.xml|word\/_rels\/document\.xml\.rels)$/.test(file.name);
    if (!wanted) return;
    if (parts.has(file.name) || (file.originalSize ?? 0) > XML_LIMIT) throw new Error("invalid_docx");
    const chunks: Uint8Array[] = [];
    let size = 0;
    file.ondata = (error, data, final) => {
      if (error) throw new Error("invalid_docx");
      size += data.length; expanded += data.length;
      if (size > XML_LIMIT || expanded > 3 * XML_LIMIT) throw new Error("document_too_complex");
      chunks.push(data);
      if (final) {
        const all = new Uint8Array(size); let offset = 0;
        for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
        parts.set(file.name, all);
      }
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  // Small compressed chunks also bound allocation when an archive lies about size.
  for (let i = 0; i < bytes.length; i += 256) unzip.push(bytes.subarray(i, i + 256), i + 256 >= bytes.length);
  if (!parts.has("word/document.xml") || !parts.has("[Content_Types].xml")) throw new Error("invalid_docx");
  return parts;
}

function xml(bytes: Uint8Array) {
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error("invalid_docx");
  return new DOMParser({ onError() { throw new Error("invalid_docx"); } }).parseFromString(source, "application/xml");
}

function extractDocx(bytes: Uint8Array): string {
  const parts = docxParts(bytes);
  const content = xml(parts.get("[Content_Types].xml")!);
  if (!content.toString().includes("wordprocessingml.document.main+xml")) throw new Error("invalid_docx");
  const links = new Map<string, string>();
  const rels = parts.get("word/_rels/document.xml.rels");
  if (rels) {
    const nodes = xml(rels).getElementsByTagNameNS("*", "Relationship");
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes.item(i)!; const url = node.getAttribute("Target") ?? "";
      if (/\/hyperlink$/.test(node.getAttribute("Type") ?? "") && /^https?:\/\//i.test(url)) links.set(node.getAttribute("Id") ?? "", url);
    }
  }
  const text: string[] = [];
  for (const [name, bytes] of parts) {
    if (!/^word\/(document|header\d+|footer\d+)\.xml$/.test(name)) continue;
    const document = xml(bytes), paragraphs = document.getElementsByTagNameNS("*", "p");
    for (let i = 0; i < paragraphs.length; i++) {
      const nodes = paragraphs.item(i)!.getElementsByTagNameNS("*", "t");
      const line: string[] = [];
      for (let n = 0; n < nodes.length; n++) line.push(nodes.item(n)?.textContent ?? "");
      const hyperlinks = paragraphs.item(i)!.getElementsByTagNameNS("*", "hyperlink");
      if (name === "word/document.xml") for (let n = 0; n < hyperlinks.length; n++) {
        const id = hyperlinks.item(n)!.getAttribute("r:id");
        if (id && links.has(id)) line.push(` ${links.get(id)}`);
      }
      text.push(line.join(""));
      if (text.join("\n").length > MAX_TEXT_CHARS) throw new Error("document_too_long");
    }
  }
  return text.join("\n");
}

/** Real binary parsing; no OCR, network fetches, scripts, images or macro execution. */
export async function extractResume(bytes: Uint8Array, mime: string): Promise<string> {
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw new Error("invalid_file_size");
  let text = "";
  if (mime === "application/pdf") {
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("invalid_pdf");
    const pdf = await getDocumentProxy(bytes, { verbosity: 0, disableFontFace: true, useSystemFonts: false });
    try {
      if (pdf.numPages > 12) throw new Error("document_too_long");
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber), content = await page.getTextContent();
        text += content.items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("") + "\n";
        const links = await page.getAnnotations({ intent: "display" });
        for (const link of links) if (typeof link.url === "string" && /^https?:\/\//i.test(link.url)) text += `Link: ${link.url}\n`;
        page.cleanup();
        if (text.length > MAX_TEXT_CHARS) throw new Error("document_too_long");
      }
    } finally { await pdf.loadingTask.destroy(); }
  } else if (mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("invalid_docx");
    text = extractDocx(bytes);
  } else throw new Error("invalid_file_type");
  text = text.replace(/\u0000/g, "").trim();
  if (text.length < 30) throw new Error("no_readable_text");
  if (text.length > MAX_TEXT_CHARS) throw new Error("document_too_long");
  return text;
}
