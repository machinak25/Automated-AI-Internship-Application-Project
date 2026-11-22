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

test('a saved resume can fill profile suggestions without another upload; saving reloads shared profile/questionnaire data',async()=>{
  const h=harness(workspace,'ResumeWorkspace');let tree=h.render();
  assert.ok(text(tree).includes('Selected resume: synthetic.pdf'));
  assert.ok(text(tree).includes('without uploading it again'));
  assert.equal(h.processCalls.length,0);
  nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox')[0].props.onChange({target:{checked:true}});
  tree=h.render();button(tree,'Extract my information').props.onClick();await flush();
  assert.equal(h.processCalls[0][0],'synthetic-resume');assert.equal(h.applies.length,0,'extraction alone never saves answers');
  const review=nodes(h.render(),n=>n.type==='ResumeReview')[0];assert.ok(review);
  await review.props.onSaved({fields:3,added:1,skipped:0});
  assert.equal(h.reloads,1);assert.ok(text(h.render()).includes('Saved 3 reviewed answers and 1 new entry.'));
});

test('switching or replacing the selected resume requires new consent before extraction',()=>{
  const h=harness(workspace,'ResumeWorkspace');h.session.resumes.push({id:'second',file_name:'second.docx',is_default:false});
  let tree=h.render();nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox')[0].props.onChange({target:{checked:true}});
  tree=h.render();nodes(tree,n=>n.type==='select'&&n.props.id==='resume-to-parse')[0].props.onChange({target:{value:'second'}});
  tree=h.render();assert.equal(button(tree,'Extract my information').props.disabled,true);assert.ok(text(tree).includes('Selected resume: second.docx'));
  nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox')[0].props.onChange({target:{checked:true}});
  tree=h.render();nodes(tree,n=>n.type==='ResumeManager')[0].props.onUploaded(h.session.resumes[1]);
  assert.equal(button(h.render(),'Extract my information').props.disabled,true);assert.equal(h.processCalls.length,0);
});

test('disabled extraction explains that uploaded files do not populate answers and never offers a paid parse',()=>{
  const h=harness(workspace,'ResumeWorkspace');h.prefillEnabled=false;const tree=h.render();
  assert.ok(nodes(tree,n=>n.type==='ResumeManager').length);
  assert.ok(text(tree).includes('does not fill your profile'));
  assert.equal(button(tree,'Extract my information'),undefined);assert.equal(h.processCalls.length,0);
});

test('consent does not carry over when a deleted selection falls back to another saved file or the object is replaced',()=>{
  const h=harness(workspace,'ResumeWorkspace');let tree=h.render();
  nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox')[0].props.onChange({target:{checked:true}});
  assert.equal(button(h.render(),'Extract my information').props.disabled,false);
  h.session.resumes=[{id:'other',file_name:'other.pdf',storage_path:'synthetic-user/other.pdf',is_default:true}];
  assert.equal(button(h.render(),'Extract my information').props.disabled,true);
  tree=h.render();nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox')[0].props.onChange({target:{checked:true}});
  assert.equal(button(h.render(),'Extract my information').props.disabled,false);
  h.session.resumes[0].storage_path='synthetic-user/replaced.pdf';
  assert.equal(button(h.render(),'Extract my information').props.disabled,true);assert.equal(h.processCalls.length,0);
});

// Reviewing suggestions that were saved before (same file within 7 days): honest, never silently discarded.
import { describeSaveResult, sameAsCurrent } from '../../src/lib/resume-review.ts';
const card=(tree,name)=>nodes(tree,n=>n.type==='section'&&text(n).includes(`Use ${name}`))[0];
const boxes=c=>nodes(c,n=>n.type==='input'&&n.props.type==='checkbox');
test('previously saved suggestions: notice shown, matching answers marked and never sent, others still need approval',async()=>{
  const h=harness(reviewFile,'ResumeReview');
  const p={...props(),status:'applied',context:{profile:{...context.profile,major:'Computer Science'},questionnaire:context.questionnaire}};
  let tree=h.render(p);
  assert.ok(text(tree).includes('You saved suggestions from this resume before'));
  const major=card(tree,'Major');assert.ok(text(major).includes('Already in your profile'));
  assert.equal(boxes(major).length,1,'no replacement box for a matching answer');assert.equal(boxes(major)[0].props.disabled,true);assert.equal(boxes(major)[0].props.checked,false);
  // Editing the value to something different makes it a real change again, which then needs approval.
  nodes(major,n=>n.type==='input'&&n.props.id==='resume-3')[0].props.onChange({target:{value:'Computer Engineering'}});
  tree=h.render(p);const edited=card(tree,'Major');assert.ok(!text(edited).includes('Already in your profile'));assert.equal(boxes(edited).length,2);
  boxes(edited)[1].props.onChange({target:{checked:true}});
  tree=h.render(p);await nodes(tree,n=>n.type==='button'&&text(n).startsWith('Save '))[0].props.onClick();await flush();
  const sent=h.applies[0].fields;
  assert.deepEqual(JSON.parse(JSON.stringify(sent.find(f=>f.key==='profile.major'))),{key:'profile.major',value:'Computer Engineering',expected:'Computer Science',replace:true});
  assert.ok(!sent.some(f=>f.key==='profile.full_name'),'an unapproved existing answer is not sent');
});
test('a matching answer selected anyway is never sent, so it can never trigger a replacement',()=>{
  assert.equal(sameAsCurrent('profile.major',' Computer  Science ','Computer Science'),true);
  assert.equal(sameAsCurrent('profile.graduation_year','2028',2028),true);
  assert.equal(sameAsCurrent('profile.gpa','3.80',3.8),true);
  assert.equal(sameAsCurrent('profile.full_name','Jordan Rivera',{full_name:'Jordan Rivera',first_name:'Jordan',last_name:'Rivera'}),true);
  assert.equal(sameAsCurrent('questionnaire.software_tools','React; Git; Tableau','React, Git'),false);
  assert.equal(sameAsCurrent('profile.minor','Math',null),false);
});
test('a backend that ignores the save reports an error, never success, and keeps the review open',async()=>{
  const h=harness(reviewFile,'ResumeReview');let saved=0;const p={...props(),status:'applied',onSaved:async()=>{saved++;}};
  h.applyResult={alreadyApplied:true,fields:0,added:0,skipped:0};
  const tree=h.render(p);await nodes(tree,n=>n.type==='button'&&text(n).startsWith('Save '))[0].props.onClick();await flush();
  const after=h.render(p);assert.equal(saved,0);assert.ok(text(after).includes('Nothing was changed'));assert.ok(text(after).includes('Review your information'));
});
test('Save is disabled when nothing would change',()=>{
  const h=harness(reviewFile,'ResumeReview');const p=props();let tree=h.render(p);
  for(const c of nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox'&&n.props.checked))c.props.onChange({target:{checked:false}});
  tree=h.render(p);const save=nodes(tree,n=>n.type==='button'&&text(n)==='Nothing selected to save')[0];assert.ok(save);assert.equal(save.props.disabled,true);
});
test('save messages state exactly what changed and never claim success for a save that changed nothing',()=>{
  assert.deepEqual(describeSaveResult({fields:3,added:1,skipped:0}),{tone:'success',text:'Saved 3 reviewed answers and 1 new entry.'});
  assert.deepEqual(describeSaveResult({fields:1,added:0,skipped:2,unchanged:1}),{tone:'success',text:'Saved 1 reviewed answer. 1 answer already matched your profile; 2 matching entries were kept as they are.'});
  const nothing=describeSaveResult({fields:0,added:0,skipped:3,unchanged:2});
  assert.equal(nothing.tone,'info');assert.ok(nothing.text.startsWith('Nothing new was saved'));assert.ok(!/\bSaved\b/.test(nothing.text));
});
test('the workspace passes the saved/ready status into the review and shows the honest message',async()=>{
  const h=harness(workspace,'ResumeWorkspace');let tree=h.render();
  nodes(tree,n=>n.type==='input'&&n.props.type==='checkbox')[0].props.onChange({target:{checked:true}});
  tree=h.render();button(tree,'Extract my information').props.onClick();await flush();
  const review=nodes(h.render(),n=>n.type==='ResumeReview')[0];assert.equal(review.props.status,'ready');
  await review.props.onSaved({fields:0,added:0,skipped:5,unchanged:0});
  const t=text(h.render());assert.ok(t.includes('Nothing new was saved'));assert.ok(!t.includes('Saved 0'));
});
test('required onboarding resume gate blocks continuation until a saved resume exists',()=>{
  const h=harness(workspace,'ResumeWorkspace');h.session.resumes=[];const props={requireResume:true,onContinue(){}};
  assert.equal(button(h.render(props),'Continue without extraction').props.disabled,true);
  assert.match(text(h.render(props)),/A resume is required/);
  h.session.resumes=[{id:'saved-synthetic',file_name:'fictional.pdf',storage_path:'synthetic-user/fictional.pdf',is_default:true}];
  assert.equal(button(h.render(props),'Continue without extraction').props.disabled,false);
});
