// The 51 questions from the live Greenhouse, Lever and Ashby forms tested on 2026-11-14
// (exact wording from the saved form pages and checklists). `previouslyUnanswered` marks the 24
// questions Applyra could not answer before the Application Preferences work.
// `menuOptions` are the options a searchable dropdown shows once opened.
// Job descriptions are excerpts of the public postings (fetched 2026-11-14), used as AI drafting context.
const ASTRANIS = `Internships at Astranis typically last for twelve weeks, and are hourly roles designed for students who are currently enrolled at a four-year university.
As an Antenna Intern, you will work closely with mechanical, thermal, and payload system engineers to design, build and test antenna systems for ongoing and next-generation satellite payloads.
Role: Leverage cutting-edge design tools to realize high-performance communications antenna systems with on-orbit flexibility. Work with vendors to design and procure antenna and RF components and validate their performance through anechoic chamber testing. Co-design antenna components and systems with Mechanical/Structural/Thermal/Payload Systems.
Requirements: Fundamental understanding of electromagnetics, including antenna fundamentals, impedance matching, transmission lines, and circuit matching. Experience measuring components using vector network analyzers, spectrum analyzers, and signal sources. Demonstrated ability to solve engineering challenges in innovative and creative ways. Capable of using industry-standard design tools such as CST, HFSS, or TICRA and scripting to solve engineering problems using Matlab or Python.
Bonus: 3D printing; link budget and system calculations (EIRP, noise figure, G/T); waveguide components; reflectors.`;
const PALANTIR = `Palantir builds software for data-driven decisions and operations. As a Deployment Strategist Intern, you'll work with Engineers, Product Designers, and other Deployment Strategists to deploy software against important problems. Your mission is to synthesize disconnected streams of thought into a cohesive understanding of what the problem is, what the data means, what the product needs, what users are motivated by, and where the impact could be. The problems require a curious and analytical mindset, a sharp intuition for product, an ability to speak the language of data, and an understanding that humans should make decisions.
Deployment Strategists are do-ers who thrive in ambiguity and react quickly to new stimuli. In this internship, you'll immerse yourself in customer workflows, explore data using quantitative analytics across large datasets, and dive into the product landscape. You can expect to: go onsite and meet with customer analysts to understand the questions they need to answer; build a case for access to relevant datasets and work with Forward Deployed Engineers to integrate data into a stable pipeline; create and lead training sessions; present results and proposals to audiences ranging from analysts to executives.`;

export const TARGETS = {
  greenhouse: { provider: 'greenhouse', company: 'Astranis', title: 'Antenna Intern (Summer 2027)', location: 'San Francisco', description: ASTRANIS },
  lever: { provider: 'lever', company: 'Palantir Technologies', title: 'Deployment Strategist, Internship', location: 'Paris, France', description: PALANTIR },
  ashby: { provider: 'ashby', company: 'Venti Technologies', title: 'Full-Stack Software Engineer Intern', location: 'Singapore' },
};

const YN = ['Yes', 'No'];
const q = (provider, label, kind, extra = {}) => ({ provider, label, kind, required: false, previouslyUnanswered: false, ...extra });
const req = { required: true };
const prev = { previouslyUnanswered: true };

export const REAL_FORM_QUESTIONS = [
  // Greenhouse: Astranis
  q('greenhouse', 'First Name *', 'text', req), q('greenhouse', 'Last Name *', 'text', req),
  q('greenhouse', 'Preferred First Name', 'text'), q('greenhouse', 'Email *', 'text', req),
  q('greenhouse', 'Country *', 'combobox', { ...req, menuOptions: ['United States +1', 'United Kingdom +44', 'France +33'] }),
  q('greenhouse', 'Phone *', 'text', req),
  q('greenhouse', 'Location (City) *', 'combobox', { ...req, menuOptions: ['Boston, Massachusetts, United States'] }),
  q('greenhouse', 'Attach', 'file', { ...prev, group: 'Resume/CV', name: 'resume' }),
  q('greenhouse', 'Attach', 'file', { ...prev, group: 'Cover Letter', name: 'cover_letter' }),
  q('greenhouse', 'LinkedIn Profile', 'text'), q('greenhouse', 'Website', 'text'),
  q('greenhouse', 'Astranis complies with U.S. Government space technology export regulations, therefore will you state which of the following applies to you: *', 'combobox',
    { ...req, ...prev, menuOptions: ['I am a U.S. Citizen.', 'I am a lawful permanent resident of the U.S. and Green Card Holder.', 'I am a refugee under 8 U.S.C. 1157.', 'I am an asylee under 8 U.S.C. 1158.', 'None of the above.'] }),
  q('greenhouse', 'What is the most impressive thing you have ever accomplished? *', 'textarea', { ...req, ...prev }),
  q('greenhouse', 'Please confirm the season you are applying for. *', 'combobox', { ...req, ...prev, menuOptions: ['Summer 2027'] }),
  q('greenhouse', 'When are you able to join Astranis as an intern? (12 week minimum) *', 'text', req),
  q('greenhouse', 'When do you plan on ending your internship? *', 'text', { ...req, ...prev }),
  q('greenhouse', 'At Astranis, we value in-person collaboration and a strong work ethic. Are you comfortable with working onsite at our San Francisco HQ 5 days a week? *', 'combobox', { ...req, ...prev, menuOptions: YN }),
  q('greenhouse', 'How did you hear about Astranis? *', 'text', { ...req, ...prev }),
  q('greenhouse', 'Select YES to receive quick text messages from Astranis regarding interview scheduling, status updates, and logistics for this role. (Message frequency varies. Standard text rates apply. Opt out anytime by replying STOP.) *', 'combobox', { ...req, ...prev, menuOptions: YN }),
  q('greenhouse', 'Gender', 'combobox', { ...prev, menuOptions: ['Male', 'Female', 'Decline To Self Identify'] }),
  q('greenhouse', 'Are you Hispanic/Latino?', 'combobox', { ...prev, menuOptions: ['Yes', 'No', 'Decline To Self Identify'] }),
  q('greenhouse', 'Veteran Status', 'combobox', { ...prev, menuOptions: ['I am not a protected veteran', 'I identify as one or more of the classifications of a protected veteran', "I don't wish to answer"] }),

  // Lever: Palantir (Paris, France)
  q('lever', 'Resume/CV ✱', 'file', { ...req, name: 'resume' }), q('lever', 'Full name ✱', 'text', req), q('lever', 'Email ✱', 'text', req),
  q('lever', 'Phone', 'text'), q('lever', 'Current location ✱', 'text', req),
  q('lever', 'Current company', 'text', prev),
  q('lever', 'LinkedIn URL', 'text'), q('lever', 'GitHub URL', 'text'), q('lever', 'Portfolio URL', 'text'),
  q('lever', 'Language Skill(s) (Check all that apply) ✱', 'checkbox-group', { ...req, options: ['English (ENG)', 'Spanish (SPA)', 'French (FRA)', 'German (DEU)', 'Choose not to disclose', 'Other'] }),
  q('lever', 'Preferred Name | What would you like us to call you?', 'text'),
  q('lever', 'Name Pronunciation | How do you pronounce your name?', 'text', prev),
  q('lever', 'Are you legally authorized to work in the country for which you are applying? ✱', 'radio-group', { ...req, ...prev, options: YN }),
  q('lever', 'Will you now or in the future require sponsorship for employment visa status (e.g., H-1B, etc.)? ✱', 'radio-group', { ...req, ...prev, options: YN }),
  q('lever', 'Which university are you currently attending or did you last attend? Please select "Other (School Not Listed)" if your school is not listed.', 'select',
    { ...req, options: ['Select...', 'Harvard University', 'Stanford University', 'Other - School Not Listed'] }),
  q('lever', 'Please tell us how you heard about this internship opportunity. ✱', 'select', { ...req, ...prev, options: ['Please select one...', 'Agency or Non-Palantir Recruiter',
    "America's Job Exchange", 'BuiltIn', 'Campus Ambassador', 'Friend or Family', 'Glassdoor', 'Hackajob', 'Hallo', 'Handshake', 'Job Board (Indeed, Monster, etc.)', 'LinkedIn',
    'Palantir Event', 'Palantir Medium Blog', 'Palantir Recruiter', 'Palantir Website', 'Rewriting the Code', 'Tapia', 'University Job Board', 'University or University Organization', 'Other'] }),
  q('lever', 'Please include your intended graduation year for the degree or relevant learning program that you are currently pursuing or have completed. ✱', 'select', { ...req, options: ['Select...', '2026', '2027', '2028', '2029'] }),
  q('lever', 'Please include your intended graduation month for the degree or relevant learning program that you are currently pursuing or have completed. ✱', 'select', { ...req, options: ['Select...', 'January', 'May', 'December'] }),
  q('lever', 'As part of our interview process, we may use AI notetakers to transcribe conversations for accuracy and efficiency. Please see our candidate privacy policy for more information on how we process your data. Your decision to opt in or out of this tooling will not impact your candidacy. ✱',
    'radio-group', { ...req, ...prev, options: ['Yes, I consent', 'No, I do not consent'] }),
  q('lever', 'ADDITIONAL INFORMATION', 'textarea', { ...prev, placeholder: 'Add a cover letter or anything else you want to share.' }),
  q('lever', 'Palantir Technologies has my consent to contact me about future job opportunities.', 'checkbox-group',
    { ...prev, options: ['Palantir Technologies has my consent to contact me about future job opportunities.'] }),

  // Ashby: Venti Technologies (Singapore)
  q('ashby', '', 'file', { ...prev, context: 'Autofill from resume Upload your resume here to autofill key application fields. Upload file' }),
  q('ashby', 'Name', 'text', req), q('ashby', 'Email', 'text', req), q('ashby', 'Resume', 'file', { ...req, name: '_systemfield_resume' }),
  q('ashby', 'Start Date of Internship', 'text', { placeholder: 'Pick date...' }),
  q('ashby', 'End Date of Internship', 'text', { ...prev, placeholder: 'Pick date...' }),
  q('ashby', 'Please state part-time, full-time or any other work arrangements.', 'text', { ...req, ...prev }),
  q('ashby', 'What are you expecting for your internship stipend?', 'text', prev),
];
