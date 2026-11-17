// "Apply with Applyra" is hidden unless the site is built with the beta explicitly switched on.
// Renders the real component source; no network or credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { autoApplyEnabled, autofillSupported } from '../../../src/lib/auto-apply-links.ts';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../../../src/components/auto-apply/apply-button.tsx', import.meta.url), 'utf8');
function render(job) {
  const mod = { exports: {} };
  const dependency = name => name === 'react/jsx-runtime' ? require(name) : name === 'next/link' ? 'a' : name === 'lucide-react' ? { Sparkles: 'svg' }
    : name === '@/components/ui/button' ? { buttonStyles: () => 'button' } : name === '@/lib/auto-apply-links' ? { autoApplyEnabled, autofillSupported } : (() => { throw new Error(name); })();
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText,
    { module: mod, exports: mod.exports, require: dependency, URL, encodeURIComponent });
  return mod.exports.ApplyWithApplyra({ job });
}
const supported = { id: '33333333-3333-4333-8333-333333333333', application_url: 'https://jobs.lever.co/fictional/id' };

test('feature flag: the Apply button and the beta endpoint are off unless NEXT_PUBLIC_AUTO_APPLY_ENABLED is exactly "true"', async () => {
  const saved = { flag: process.env.NEXT_PUBLIC_AUTO_APPLY_ENABLED, url: process.env.NEXT_PUBLIC_AUTO_APPLY_API_URL };
  try {
    for (const value of [undefined, '', 'false', 'TRUE', '1', 'yes']) {
      if (value === undefined) delete process.env.NEXT_PUBLIC_AUTO_APPLY_ENABLED; else process.env.NEXT_PUBLIC_AUTO_APPLY_ENABLED = value;
      assert.equal(autoApplyEnabled(), false, String(value));
      assert.equal(render(supported), null, `no button when the flag is ${value}`);
    }
    process.env.NEXT_PUBLIC_AUTO_APPLY_ENABLED = 'true';
    const button = render(supported);
    assert.equal(button.props.href, `/auto-apply?job=${supported.id}`);
    // Every listing gets "Apply with Aplyvio"; for unsupported employer sites it leads to the honest hand-off
    // (employer link + saved answers), never to autofill, which the backend refuses for such targets anyway.
    const other = render({ ...supported, application_url: 'https://careers.example.com/apply' });
    assert.equal(other.props.href, `/auto-apply?job=${supported.id}`);
    assert.match(other.props.title, /cannot be filled automatically/);
    assert.match(button.props.title, /assisted application/);
    // The backend URL alone does not activate anything.
    assert.match(readFileSync(new URL('../../../src/lib/auto-apply.ts', import.meta.url), 'utf8'), /if\(!value\|\|!autoApplyEnabled\(\)\)return null;/);
  } finally {
    for (const [key, value] of [['NEXT_PUBLIC_AUTO_APPLY_ENABLED', saved.flag], ['NEXT_PUBLIC_AUTO_APPLY_API_URL', saved.url]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
