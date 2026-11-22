// Component event tests with synthetic accounts/files and mocked persistence.
// These tests never create a Supabase client or upload to any real bucket.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const compiled = new Map();
const flowFile = 'src/components/onboarding/onboarding-flow.tsx';
const managerFile = 'src/components/app/resume-manager.tsx';
const firstFile = 'src/components/onboarding/resume-first-onboarding.tsx';

function harness(file) {
  const hooks = [];
  const modules = new Map();
  let cursor = 0;
  const h = { saves: [], redirects: [], uploads: [], uploadStates: [], reloads: 0 };
  const react = {
    ...require('react'),
    useState(initial) {
      const slot = cursor++;
      if (!(slot in hooks)) hooks[slot] = typeof initial === 'function' ? initial() : initial;
      return [hooks[slot], value => {
        hooks[slot] = typeof value === 'function' ? value(hooks[slot]) : value;
      }];
    },
    useRef(initial) {
      const slot = cursor++;
      if (!(slot in hooks)) hooks[slot] = { current: initial };
      return hooks[slot];
    },
  };

  function load(path) {
    path = resolve(root, path);
    if (modules.has(path)) return modules.get(path).exports;
    const mod = { exports: {} };
    modules.set(path, mod);
    if (!compiled.has(path)) compiled.set(path, ts.transpileModule(readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText);
    function dependency(specifier) {
      if (specifier === 'react') return react;
      if (specifier === 'react/jsx-runtime') return require(specifier);
      if (specifier === 'next/navigation') return { useRouter: () => ({ replace: href => h.redirects.push(href) }) };
      if (specifier === 'lucide-react') return new Proxy({}, { get: (_, name) => String(name) });
      const target = specifier.startsWith('@/')
        ? resolve(root, 'src', specifier.slice(2)) : resolve(dirname(path), specifier);
      if (target.endsWith('/supabase')) return { supabase: {} };
      if (target.endsWith('/session-provider')) return { useSession: () => h.session };
      if (target.endsWith('/resume-manager')) return { ResumeManager: 'ResumeManager' };
      if (target.includes('/components/')) return new Proxy({}, { get: (_, name) => ({
        Button: 'button', Card: 'section', Notice: 'aside', Field: 'input', Select: 'select',
      })[name] ?? String(name) });
      if (specifier.startsWith('@/') || specifier.startsWith('.')) return load(target + '.ts');
      return require(specifier);
    }
    runInNewContext(compiled.get(path), {
      module: mod, exports: mod.exports, require: dependency,
      process: { env: {} },
      window: { scrollTo() {} }, document: { getElementById: () => null },
    }, { filename: path });
    if (path.endsWith('/profile.ts')) mod.exports.saveProfile = async (userId, patch) => {
      h.saves.push({ userId, patch });
      return h.saveError ? { profile: null, error: { message: h.saveError } }
        : { profile: { ...h.session.profile, ...patch }, error: null };
    };
    if (path.endsWith('/resumes.ts')) mod.exports.uploadResume = async (...args) => {
      h.uploads.push(args);
      return h.uploadImpl ? h.uploadImpl(...args) : { error: null };
    };
    return mod.exports;
  }

  h.load = load;
  const profile = load('src/lib/profile.ts').normalizeProfile({
    full_name: 'Test Student', school: 'Example University', academic_year: 'Junior',
    major: 'Computer Science', graduation_year: 2028, opportunity_types: ['internship'],
    fields_of_interest: ['engineering'], linkedin_url: 'https://example.org/student',
    onboarding_step: 4,
  });
  h.session = {
    userId: 'synthetic-user', profile, resumes: [],
    setProfile: value => { h.session.profile = value; },
    reload: async () => { h.reloads++; h.session.resumes = [resume]; },
  };
  const component = load(file)[file === flowFile ? 'OnboardingFlow' : file === firstFile ? 'ResumeFirstOnboarding' : 'ResumeManager'];
  h.render = (props = {}) => { cursor = 0; return component(props); };
  return h;
}

const resume = { id: 'synthetic-resume', file_name: 'student.pdf', is_default: true,
  mime_type: 'application/pdf', file_size: 100, created_at: '2026-01-01T00:00:00Z' };
const flush = () => new Promise(resolve => setImmediate(resolve));
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(text).join('') : node?.props ? text(node.props.children) : '';
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return tree?.props ? [tree, ...nodes(tree.props.children)] : [];
}
const find = (tree, predicate) => {
  const node = nodes(tree).find(predicate);
  assert.ok(node, 'expected component control');
  return node;
};
const button = (tree, label) => find(tree, n => n.type === 'button' && text(n) === label);
const submit = tree => find(tree, n => n.type === 'form').props.onSubmit({ preventDefault() {} });

test('preferences lead to the resume prompt before onboarding is marked complete', async () => {
  const h = harness(flowFile);
  let tree = h.render();
  assert.match(text(tree), /Step 5 of 6/);
  assert.equal(button(tree, 'Continue').props.disabled, false);
  submit(tree); await flush();
  assert.equal(h.saves[0].patch.onboarding_step, 5);
  assert.equal(h.saves[0].patch.onboarding_completed_at, undefined);
  assert.deepEqual(h.redirects, []);
  tree = h.render();
  assert.match(text(tree), /Add your resume/);
  assert.equal(button(tree, 'Finish').props.disabled, true);
  assert.ok(button(tree, 'Skip for now'));
  assert.equal(find(tree, n => n.type === 'ResumeManager').props.compact, true);
});

test('the resume step is optional and saves completion without clearing profile fields', async () => {
  const h = harness(flowFile);
  h.session.profile.onboarding_step = 5;
  button(h.render(), 'Skip for now').props.onClick(); await flush();
  assert.equal(h.saves[0].patch.onboarding_step, 6);
  assert.ok(Number.isFinite(Date.parse(h.saves[0].patch.onboarding_completed_at)));
  assert.equal(h.session.profile.full_name, 'Test Student');
  assert.deepEqual(h.session.resumes, []);
  assert.deepEqual(h.redirects, ['/dashboard']);
});

test('uploading locks navigation and completion; a saved resume enables Finish', async () => {
  const h = harness(flowFile);
  h.session.profile.onboarding_step = 5;
  const uploader = find(h.render(), n => n.type === 'ResumeManager');
  uploader.props.onUploadingChange(true);
  let tree = h.render();
  assert.ok(nodes(tree).filter(n => n.type === 'button').every(n => n.props.disabled));
  submit(tree);
  button(tree, 'Skip for now').props.onClick();
  button(tree, 'Back').props.onClick();
  assert.equal(h.saves.length, 0);
  assert.match(text(h.render()), /Add your resume/);
  h.session.resumes = [resume];
  uploader.props.onUploadingChange(false);
  tree = h.render();
  assert.equal(button(tree, 'Finish').props.disabled, false);
  submit(tree); await flush();
  assert.equal(h.saves[0].patch.onboarding_step, 6);
  assert.deepEqual(h.redirects, ['/dashboard']);
});

test('a failed completion can be retried without re-uploading the resume', async () => {
  const h = harness(flowFile);
  h.session.profile.onboarding_step = 5;
  h.session.resumes = [resume]; h.saveError = 'Temporary save failure';
  submit(h.render()); await flush();
  assert.deepEqual(h.redirects, []);
  assert.equal(h.session.profile.onboarding_completed_at, null);
  assert.match(text(h.render()), /Temporary save failure/);
  h.saveError = null;
  submit(h.render()); await flush();
  assert.equal(h.uploads.length, 0);
  assert.deepEqual(h.redirects, ['/dashboard']);
});

test('completed and legacy accounts are not forced back through onboarding', () => {
  const h = harness(flowFile), setup = h.load('src/lib/setup.ts');
  assert.equal(setup.ONBOARDING_STEP_COUNT, 6);
  assert.equal(setup.needsOnboarding({ ...h.session.profile,
    onboarding_step: 5, onboarding_completed_at: '2026-01-01T00:00:00Z' }), false);
  assert.equal(setup.needsOnboarding({ ...h.session.profile, onboarding_step: null }), false);
  assert.equal(setup.needsOnboarding({ ...h.session.profile, onboarding_step: 5 }), true);
  h.session.profile = null;
  assert.match(text(h.render()), /Step 1 of 6/);
});

test('uploader reports busy until storage and session reload finish, using the account default', async () => {
  const h = harness(managerFile); let finish;
  h.uploadImpl = () => new Promise(resolve => { finish = resolve; });
  const props = { onUploadingChange: value => h.uploadStates.push(value) };
  const input = find(h.render(props), n => n.type === 'input' && n.props.type === 'file');
  input.props.onChange({ target: { files: [new File(['synthetic PDF'], 'student.pdf')] } });
  assert.deepEqual(h.uploadStates, [true]);
  assert.equal(h.uploads[0][0], 'synthetic-user'); assert.equal(h.uploads[0][2], true);
  assert.equal(find(h.render(props), n => n.type === 'input').props.disabled, true);
  finish({ error: null }); await flush();
  assert.deepEqual(h.uploadStates, [true, false]); assert.equal(h.reloads, 1);
  assert.match(text(h.render(props)), /student.pdf uploaded/);
});

test('invalid/oversized files and disabled uploads never reach storage', async () => {
  const h = harness(managerFile), props = { onUploadingChange: value => h.uploadStates.push(value) };
  const change = file => find(h.render(props), n => n.type === 'input').props.onChange({ target: { files: [file] } });
  change(new File(['synthetic text'], 'student.txt')); await flush();
  assert.match(text(h.render(props)), /Upload a PDF or Word/);
  change({ name: 'large.pdf', size: 5 * 1024 * 1024 + 1 }); await flush();
  assert.match(text(h.render(props)), /5.0 MB or smaller/);
  find(h.render({ ...props, disabled: true }), n => n.type === 'input')
    .props.onChange({ target: { files: [new File(['synthetic PDF'], 'student.pdf')] } });
  assert.equal(h.uploads.length, 0); assert.deepEqual(h.uploadStates, []);
});

test('upload rejection or exception releases navigation and shows an error', async () => {
  for (const throws of [false, true]) {
    const h = harness(managerFile), props = { onUploadingChange: value => h.uploadStates.push(value) };
    h.uploadImpl = async () => { if (throws) throw Error('Synthetic network failure'); return { error: { message: 'Synthetic upload rejection' } }; };
    find(h.render(props), n => n.type === 'input').props.onChange({
      target: { files: [new File(['synthetic PDF'], 'student.pdf')] },
    });
    await flush();
    assert.deepEqual(h.uploadStates, [true, false]); assert.equal(h.reloads, 0);
    assert.equal(find(h.render(props), n => n.type === 'aside').props.tone, 'error');
    assert.equal(find(h.render(props), n => n.type === 'input').props.disabled, false);
  }
});

// Resume-first onboarding: whatever the resume did not answer must be answered before setup can finish.
function questionsStage(patch = {}, questionnaire = null) {
  const h = harness(firstFile);
  h.session.profile = { ...h.session.profile, onboarding_step: 6, onboarding_completed_at: null, ...patch };
  h.session.questionnaire = questionnaire;
  Object.assign(h.session, { entries: [], employerAnswers: [], disclosures: null, resumes: [resume] });
  return h;
}
test('onboarding lists every required answer the resume did not supply and cannot finish until each is answered', async () => {
  const h = questionsStage();
  const tree = h.render();
  const body = text(tree);
  assert.ok(body.includes('Still needed before you finish (8)'), body);
  for (const item of ['Personal & contact: Phone', 'Personal & contact: City', 'Skills: At least one skill', 'Application questions: Work authorization',
    'Application questions: Sponsorship', 'Application questions: Relocation', 'Application questions: Start date', 'Application questions: Hours per week']) assert.ok(body.includes(item), item);
  assert.ok(!body.includes('complete the unanswered questions later'), 'no way to skip required answers');
  const finish = find(tree, n => n.type === 'button' && text(n) === 'Finish setup');
  assert.equal(finish.props.disabled, true);
  await finish.props.onClick(); await flush();
  assert.equal(h.saves.length, 0, 'finishing is refused while answers are missing');
  const links = nodes(tree).filter(n => n.type === 'a').map(n => n.props.href);
  assert.ok(links.includes('#personal') && links.includes('#application'), 'each item links to its questionnaire section');
});
test('declined eligibility answers count; optional experience, summary and self-identification never block finishing', async () => {
  const q = { ...harness(firstFile).load('src/lib/questionnaire.ts').EMPTY_QUESTIONNAIRE, programming_languages: 'Python',
    authorized_to_work_us: true, requires_sponsorship: false, earliest_start_date: '2027-06-01', hours_per_week: 40, declined_questions: ['willing_to_relocate'] };
  const h = questionsStage({ phone: '(555) 010-0000', city: 'Example City' }, q);
  const tree = h.render();
  assert.ok(text(tree).includes('Every required question is answered'));
  const finish = find(tree, n => n.type === 'button' && text(n) === 'Finish setup');
  assert.equal(finish.props.disabled, false);
  await finish.props.onClick(); await flush();
  assert.equal(h.saves.length, 1);
  assert.equal(h.saves[0].patch.onboarding_step, 6);
  assert.ok(h.saves[0].patch.onboarding_completed_at);
});
test('resume-first onboarding cannot enter questions or finish without a saved resume',()=>{
  const h=questionsStage();h.session.resumes=[];const tree=h.render();
  const workspace=find(tree,n=>n.type==='ResumeWorkspace');assert.equal(workspace.props.requireResume,true);
  workspace.props.onContinue();const after=h.render();assert.equal(nodes(after).some(n=>n.type==='button'&&text(n)==='Finish setup'),false);assert.equal(h.saves.length,0);
});
