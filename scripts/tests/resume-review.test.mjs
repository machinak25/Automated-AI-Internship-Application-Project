import assert from 'node:assert/strict';
import test from 'node:test';
import { draft } from './resume-fixtures.mjs';
import { harness, context, nodes, button, text } from './resume-ui-harness.mjs';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const reviewFile='src/components/resume/resume-review.tsx', workspace='src/components/resume/resume-workspace.tsx';
const props=()=>({jobId:'synthetic-job',draft:draft(),context,onSaved:async()=>{},onCancel:()=>{}});
test('review defaults existing answers OFF, missing answers ON, and saves only explicitly selected suggestions',async()=>{
  const h=harness(reviewFile,'ResumeReview');let tree=h.render(props());
  const checks=nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox');
  assert.equal(checks[0].props.checked,false);assert.equal(checks[1].props.checked,false);assert.equal(checks[2].props.checked,true);
  assert.equal(nodes(tree,n=>n.type==='input'&&n.props.id==='resume-0')[0].props.value,'Jordan Example');
  const save=nodes(tree,n=>n.type==='button'&&text(n).startsWith('Save '))[0];await save.props.onClick();await flush();
  assert.equal(h.applies.length,1);assert.ok(!h.applies[0].fields.some(f=>f.key==='profile.full_name'));
  assert.ok(!h.applies[0].fields.some(f=>f.key==='profile.major'));assert.ok(!h.applies[0].fields.some(f=>f.key==='questionnaire.programming_languages'));
  assert.ok(h.applies[0].fields.some(f=>f.key==='profile.school'));assert.equal(h.applies[0].entries.length,5);
});
test('existing values cannot be replaced just by selecting a suggestion; explicit approval and edited value are sent together',async()=>{
  const h=harness(reviewFile,'ResumeReview');const p=props();let tree=h.render(p);
  nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox')[0].props.onChange({target:{checked:true}});
  tree=h.render(p);await nodes(tree,n=>n.type==='button'&&text(n).startsWith('Save '))[0].props.onClick();await flush();assert.equal(h.applies.length,0);assert.ok(text(h.render(p)).includes('Approve replacing'));
  tree=h.render(p);
  nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox')[1].props.onChange({target:{checked:true}});
  nodes(tree,n=>n.type==='input'&&n.props.id==='resume-0')[0].props.onChange({target:{value:'Student Corrected Name'}});
  tree=h.render(p);await nodes(tree,n=>n.type==='button'&&text(n).startsWith('Save '))[0].props.onClick();await flush();
  const field=h.applies[0].fields.find(f=>f.key==='profile.full_name');assert.equal(field.value,'Student Corrected Name');assert.equal(field.replace,true);assert.equal(field.expected.full_name,'Original Name');
});
test('failed save keeps editable review and supports retry without processing or uploading again',async()=>{
  const h=harness(reviewFile,'ResumeReview');const p=props();h.saveError='Synthetic save failure';let tree=h.render(p);
  await nodes(tree,n=>n.type==='button'&&text(n).startsWith('Save '))[0].props.onClick();await flush();tree=h.render(p);assert.ok(text(tree).includes('Synthetic save failure'));
  h.saveError=null;await nodes(tree,n=>n.type==='button'&&text(n).startsWith('Save '))[0].props.onClick();await flush();assert.equal(h.applies.length,2);assert.equal(h.processCalls.length,0);
});
test('resume processing is disabled until explicit consent; busy state prevents navigation and repeat calls',async()=>{
  const h=harness(workspace,'ResumeWorkspace'), p={onContinue(){}};let tree=h.render(p);
  assert.equal(button(tree,'Extract my information').props.disabled,true);
  nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox')[0].props.onChange({target:{checked:true}});
  tree=h.render(p);assert.equal(button(tree,'Extract my information').props.disabled,false);
  const processing=button(tree,'Extract my information').props.onClick();tree=h.render(p);
  assert.equal(button(tree,'Extract my information').props.disabled,true);assert.equal(button(tree,'Continue manually').props.disabled,true);
  await processing;await flush();assert.equal(h.processCalls.length,1);
});
test('processing errors preserve uploaded file and manual fallback',async()=>{
  const h=harness(workspace,'ResumeWorkspace'), p={onContinue(){}};h.parseError='Synthetic provider failure';let tree=h.render(p);
  nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox')[0].props.onChange({target:{checked:true}});tree=h.render(p);
  await button(tree,'Extract my information').props.onClick();await flush();tree=h.render(p);assert.ok(text(tree).includes('Synthetic provider failure'));
  assert.equal(button(tree,'Continue manually').props.disabled,false);assert.equal(h.session.resumes.length,1);
});
