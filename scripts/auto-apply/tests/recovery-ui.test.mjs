import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { nodes, text } from '../../tests/resume-ui-harness.mjs';

const require = createRequire(import.meta.url);

const source = readFileSync(
  new URL('../../../src/components/apply/in-progress.tsx', import.meta.url),
  'utf8'
);

function harness(overrides = {}) {
  let cursor = 0;
  const hooks = [];
  const calls = [];
  const mod = { exports: {} };

  const question = {
    id: 'project-question',
    wording: 'Describe a recent project',
    kind: 'textarea',
    required: true,
    options: [],
    category: 'input',
    reason: 'The employer rejected this answer.',
    proposed: 'Previous rejected answer',
    reusable: true,
  };

  const run = {
    id: 'synthetic-run',
    company: 'Fictional Company',
    title: 'Software Intern',
    kind: 'controlled_test',
    status: 'needs_attention',
    stage: 'waiting_for_answers',
    error_code: 'employer_rejected_form',
    progress: {
      filled: 5,
      total: 6,
      rejectedIds: [question.id],
    },
    missing_questions: [question],
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };

  const react = {
    ...require('react'),
    useState(initial) {
      const i = cursor++;
      if (!(i in hooks)) hooks[i] = initial;
      return [
        hooks[i],
        value => {
          hooks[i] = typeof value === 'function'
            ? value(hooks[i]) : value;
        },
      ];
    },
    useRef() {
      return { current: null };
    },
    useEffect() {},
  };

  class ApplyApiError extends Error {}

  function dependency(name) {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return require(name);
    if (name === 'next/link') return 'a';
    if (name === 'next/navigation') return {};
    if (name === 'lucide-react') {
      return new Proxy({}, {
        get: (_, key) => String(key),
      });
    }

    if (name === '@/lib/one-click-apply') {
      return {
        ACTIVE_STATUSES: ['needs_attention', 'applying', 'ready_to_resume'],
        WORKING_STATUSES: ['applying', 'ready_to_resume'],
        STATUS_LABEL: {
          needs_attention: 'Needs attention',
          submitted: 'Submitted',
        },
        STAGE_LABEL: {},
        formatWhen: () => 'Today',
        ApplyApiError,
        applyRequest: async (path, body) => {
          calls.push({ path, body });
          return {
            run: { ...run, status: 'ready_to_resume' },
          };
        },
      };
    }

    if (name === '@/lib/utils') {
      return { cn: (...args) => args.filter(Boolean).join(' ') };
    }

    if (name === '@/lib/supabase') return {};
    if (name === './apply-authorization') return {};

    if (name.startsWith('@/components/')) {
      return new Proxy({}, {
        get: (_, key) => key === 'inputStyles'
          ? () => 'test-input'
          : ({
              Button: 'button',
              ButtonLink: 'a',
              Notice: 'aside',
            })[key] ?? String(key),
      });
    }

    throw new Error(`Unexpected dependency: ${name}`);
  }

  const code = ts.transpileModule(
    source + '\nexport { RunCard, QuestionInput, StatusBadge };',
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }
  ).outputText;

  runInNewContext(code, {
    module: mod,
    exports: mod.exports,
    require: dependency,
  });

  function expand(node) {
    if (Array.isArray(node)) return node.map(expand);
    if (!node || typeof node !== 'object' || !node.props) return node;

    if (typeof node.type === 'function') {
      return expand(node.type(node.props));
    }

    return {
      ...node,
      props: {
        ...node.props,
        children: expand(node.props.children),
      },
    };
  }

  return {
    run,
    question,
    calls,
    render() {
      cursor = 0;
      return expand(mod.exports.RunCard({
        run,
        focused: false,
        onChange() {},
      }));
    },
  };
}

function button(tree, wording) {
  return nodes(tree, n =>
    n.type === 'button' && text(n) === wording
  )[0];
}

function textarea(tree) {
  return nodes(tree, n => n.type === 'textarea')[0];
}

test('recovery displays correction status and preserved progress', () => {
  const h = harness();
  const tree = h.render();

  assert.match(text(tree), /Correction needed/);
  assert.match(text(tree), /Correction required/);
  assert.match(text(tree), /5 of 6 fields previously completed/);
  assert.match(text(tree), /not been verified as submitted/);
});

test('rejected proposed answers are not automatically accepted', () => {
  const h = harness();
  const tree = h.render();

  assert.equal(textarea(tree).props.value, '');
  assert.equal(button(tree, 'Save correction & resume').props.disabled, true);
  assert.equal(h.calls.length, 0);
});

test('blank corrections cannot enable resume', () => {
  const h = harness();
  let tree = h.render();

  textarea(tree).props.onChange({
    target: { value: '   ' },
  });

  tree = h.render();

  assert.equal(button(tree, 'Save correction & resume').props.disabled, true);
});

test('explicit correction enables resume and sends the new answer', async () => {
  const h = harness();
  let tree = h.render();

  textarea(tree).props.onChange({
    target: { value: 'My corrected project description.' },
  });

  tree = h.render();

  const save = button(tree, 'Save correction & resume');

  assert.equal(save.props.disabled, false);

  await save.props.onClick();

  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].path, '/runs/synthetic-run/answers');

  const payload = JSON.parse(JSON.stringify(h.calls[0].body));

  assert.deepEqual(payload.answers, [{
    questionId: h.question.id,
    value: 'My corrected project description.',
    reuse: false,
  }]);

  tree = h.render();
  assert.equal(textarea(tree).props.value, '');
});

test('unresolved rejected fields prevent retry even without question metadata', () => {
  const h = harness({ missing_questions: [] });
  const tree = h.render();

  assert.equal(button(tree, 'Retry'), undefined);
  assert.equal(h.calls.length, 0);
});

test('ordinary missing questions retain normal answer behavior', () => {
  const h = harness({
    error_code: 'missing_answers',
    progress: { filled: 5, total: 6 },
  });

  const tree = h.render();

  assert.doesNotMatch(text(tree), /Correction needed/);
  assert.equal(textarea(tree).props.value, 'Previous rejected answer');
  assert.equal(button(tree, 'Save & resume').props.disabled, false);
});

test('ordinary recoverable failures still offer retry', () => {
  const h = harness({
    error_code: 'browser_unavailable',
    missing_questions: [],
    progress: {},
  });

  assert.ok(button(h.render(), 'Retry'));
});
