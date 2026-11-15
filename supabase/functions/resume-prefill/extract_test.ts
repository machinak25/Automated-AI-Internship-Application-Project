import assert from "node:assert/strict";
import { pdf, docx } from "../../../scripts/tests/resume-fixtures.mjs";
import { extractResume } from "./extract.ts";

Deno.test("PDF and DOCX extraction also runs in Deno without canvas, network or subprocesses", async () => {
  const pdfText = await extractResume(pdf(), "application/pdf");
  const docxText = await extractResume(docx(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  for (const text of [pdfText, docxText]) {
    assert.ok(text.includes("Example Robotics"));
    assert.ok(text.includes("Python, SQL, JavaScript"));
  }
});
