// Builds a small, valid one-page PDF resume for a synthetic student (no PDF library needed).
// Every page is stamped as a synthetic test document.
const escape = text => String(text).replace(/[\\()]/g, c => '\\' + c).replace(/[^\x20-\x7e]/g, '?');

export function syntheticResumePdf(student) {
  const lines = [
    ['F2', 20, `${student.firstName} ${student.lastName}`],
    ['F1', 10, `${student.email}  |  ${student.phone}`],
    ['F1', 9, 'SYNTHETIC TEST RESUME - fictional person, for Applyra autofill testing only'],
    ['F2', 13, 'Education'],
    ['F1', 11, `${student.university} - B.S. ${student.major}, expected ${student.graduationYear}`],
    ['F2', 13, 'Skills'],
    ['F1', 11, student.skills.join(', ')],
    ['F2', 13, 'Projects'],
    ['F1', 11, 'Campus Events Finder - React web app with a Python and SQL backend (fictional).'],
    ['F1', 11, 'Course Load Dashboard - Tableau analysis of synthetic enrollment data (fictional).'],
  ];
  let y = 740;
  const ops = ['BT'];
  for (const [font, size, text] of lines) {
    if (font === 'F2' && size === 13) y -= 10;
    ops.push(`/${font} ${size} Tf 1 0 0 1 72 ${y} Tm (${escape(text)}) Tj`);
    y -= size + 8;
  }
  ops.push('ET');
  const content = ops.join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    `<< /Title (${escape(`${student.firstName} ${student.lastName} - Synthetic Test Resume`)}) /Producer (Applyra autofill test) >>`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => { const at = Buffer.byteLength(pdf); pdf += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const buffer = Buffer.from(pdf, 'latin1');

  // Self-check: every cross-reference offset must point at its object header.
  offsets.forEach((o, i) => {
    if (!buffer.subarray(o, o + 12).toString('latin1').startsWith(`${i + 1} 0 obj`)) throw new Error('Bad PDF cross-reference table.');
  });
  return buffer;
}
