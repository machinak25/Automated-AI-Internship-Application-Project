import { zipSync, strToU8 } from 'fflate';
import { Buffer } from 'node:buffer';
export const lines = [
  'Jordan Example', 'jordan@example.edu | +1 202 555 0101 | Irvine, CA',
  'https://linkedin.com/in/jordan-example | https://github.com/jordan-example',
  'Example University', 'Bachelor of Science in Computer Science',
  'Minor: Mathematics | Expected graduation: June 2030 | GPA: 3.80',
  'Example Community College | Associate of Science | August 2022 - May 2024',
  'Software Engineering Intern | Example Robotics | January 2025 - Present',
  'Built scheduling tools using Python and SQL.',
  'Tutor | Example Learning Center | September 2024 - May 2025',
  'Tutored algebra and maintained student resources.',
  'Campus Planner | Project | February 2025 - Present',
  'Built a planner using JavaScript. https://example.org/planner',
  'Programming languages: Python, SQL, JavaScript',
  'Tools: Git, Docker | Skills: Data analysis, Teamwork',
  'Certification: Example Cloud Foundations | Award: Example Hackathon Winner',
  'Volunteer Tutor | Example Food Bank | May 2024 - August 2024',
];
export function pdf(textLines = lines) {
  const escaped = s => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const content = `BT /F1 10 Tf 40 780 Td 14 TL\n${textLines.map((l, i) => `${i ? 'T* ' : ''}(${escaped(l)}) Tj`).join('\n')}\nET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 820] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`];
  let body = '%PDF-1.7\n'; const offsets = [0];
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(body)); body += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body));
}
const xml = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export function docx(textLines = lines, extra = {}) {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    'word/document.xml': strToU8(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${textLines.map(l => `<w:p><w:r><w:t>${xml(l)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`), ...extra,
  });
}
const f = (key, value, evidence = value) => ({ key, value, evidence });
export function draft() {
  return { fields: [f('profile.full_name', 'Jordan Example'), f('profile.contact_email', 'jordan@example.edu'),
    f('profile.school', 'Example University'), f('profile.major', 'Computer Science'), f('profile.degree_level', 'bachelors', 'Bachelor of Science in Computer Science'),
    f('profile.graduation_month', '6', 'Expected graduation: June 2030'), f('profile.graduation_year', '2030'), f('profile.gpa', '3.80', 'GPA: 3.80'),
    f('questionnaire.programming_languages', 'Python, SQL, JavaScript'), f('questionnaire.software_tools', 'Git, Docker'),
    f('questionnaire.technical_skills', 'Data analysis, Teamwork'), f('questionnaire.certifications', 'Example Cloud Foundations')],
    entries: [
      { entry_type: 'internship', fields: [f('title', 'Software Engineering Intern'), f('organization', 'Example Robotics'), f('start_year', '2025'), f('start_month', '1', 'January 2025'), f('is_current', 'true', 'Present'), f('description', 'Built scheduling tools using Python and SQL.')] },
      { entry_type: 'work', fields: [f('title', 'Tutor'), f('organization', 'Example Learning Center'), f('start_year', '2024'), f('start_month', '9', 'September 2024'), f('end_year', '2025'), f('end_month', '5', 'May 2025'), f('description', 'Tutored algebra and maintained student resources.')] },
      { entry_type: 'project', fields: [f('title', 'Campus Planner'), f('description', 'Built a planner using JavaScript. https://example.org/planner')] },
      { entry_type: 'education', fields: [f('title', 'Bachelor of Science in Computer Science'), f('organization', 'Example University'), f('end_month', '6', 'Expected graduation: June 2030'), f('end_year', '2030')] },
      { entry_type: 'education', fields: [f('title', 'Associate of Science'), f('organization', 'Example Community College'), f('start_year', '2022'), f('start_month', '8', 'August 2022'), f('end_year', '2024'), f('end_month', '5', 'May 2024')] },
    ] };
}
