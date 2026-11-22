import { ACADEMIC_YEARS, FIELDS_OF_INTEREST, OPPORTUNITY_TYPES, type Option } from './options';
import { fullNameOf } from './profile';
import { isAddressed, type QuestionKey } from './questionnaire';
import type { AccountData } from './setup';
import type { VoiceField } from '../../supabase/functions/_shared/voice-contract';
export type GuidedQuestion = {
  field: string; group: 'profile'|'questionnaire'; label: string; prompt: string;
  kind: 'text'|'number'|'date'|'choices'|'boolean'; options?: Option[]; multiple?: boolean;
  voiceField?: VoiceField; declinable?: boolean;
};
const QUESTIONS: GuidedQuestion[] = [
  {field:'full_name',group:'profile',label:'Full name',prompt:'What is your full name?',kind:'text',voiceField:'full_name'},
  {field:'phone',group:'profile',label:'Phone',prompt:'What phone number should employers use to contact you?',kind:'text',voiceField:'phone'},
  {field:'city',group:'profile',label:'City',prompt:'Which city do you currently live in?',kind:'text',voiceField:'city'},
  {field:'school',group:'profile',label:'University',prompt:'Which university or college do you attend?',kind:'text',voiceField:'school'},
  {field:'academic_year',group:'profile',label:'Academic year',prompt:'What is your current academic year?',kind:'choices',options:ACADEMIC_YEARS,voiceField:'academic_year'},
  {field:'major',group:'profile',label:'Major',prompt:'What is your major or field of study?',kind:'text',voiceField:'major'},
  {field:'graduation_year',group:'profile',label:'Graduation year',prompt:'What year do you expect to graduate?',kind:'number',voiceField:'graduation_year'},
  {field:'technical_skills',group:'questionnaire',label:'At least one skill',prompt:'What technical skills, programming languages or tools do you know?',kind:'text',voiceField:'technical_skills'},
  {field:'opportunity_types',group:'profile',label:"What you're looking for",prompt:'What kinds of opportunities are you looking for?',kind:'choices',options:OPPORTUNITY_TYPES,multiple:true,voiceField:'opportunity_types'},
  {field:'fields_of_interest',group:'profile',label:'Fields of interest',prompt:'Which career fields interest you?',kind:'choices',options:FIELDS_OF_INTEREST,multiple:true,voiceField:'fields_of_interest'},
  // These are direct student choices, never an AI interpretation of eligibility or legal answers.
  {field:'authorized_to_work_us',group:'questionnaire',label:'Work authorization',prompt:'Are you legally authorized to work in the United States?',kind:'boolean',declinable:true},
  {field:'requires_sponsorship',group:'questionnaire',label:'Sponsorship',prompt:'Will you now or in the future require employer sponsorship for a visa?',kind:'boolean',declinable:true},
  {field:'willing_to_relocate',group:'questionnaire',label:'Relocation',prompt:'Are you willing to relocate for an opportunity?',kind:'boolean',declinable:true},
  {field:'earliest_start_date',group:'questionnaire',label:'Start date',prompt:'What is your earliest available start date? Say the month, day and year.',kind:'date',voiceField:'earliest_start_date'},
  {field:'hours_per_week',group:'questionnaire',label:'Hours per week',prompt:'How many hours per week are you available to work?',kind:'number',voiceField:'hours_per_week'},
];
export const GUIDED_QUESTION_COUNT = QUESTIONS.length;
export function remainingOnboardingQuestions(data:AccountData):GuidedQuestion[]{
  return QUESTIONS.filter(q=>{
    if(q.field==='full_name')return !fullNameOf(data.profile).trim();
    if(q.field==='technical_skills')return ![data.questionnaire?.technical_skills,data.questionnaire?.programming_languages,data.questionnaire?.software_tools].some(v=>v?.trim());
    if(q.group==='questionnaire')return !isAddressed(data.questionnaire,q.field as QuestionKey);
    const value=data.profile?.[q.field as keyof NonNullable<AccountData['profile']>];
    return Array.isArray(value)?value.length===0:value==null||String(value).trim()==='';
  });
}
export function confirmedQuestionValue(q:GuidedQuestion,value:string|string[]|boolean):string|string[]|number|boolean {
  if(q.kind==='boolean'){if(typeof value!=='boolean')throw Error('Choose Yes or No first.');return value;}
  if(q.kind==='choices'){
    const values=Array.isArray(value)?value:typeof value==='string'&&value?[value]:[];
    if(!values.length||(!q.multiple&&values.length!==1)||values.some(v=>!q.options?.some(o=>o.value===v)))throw Error('Choose a listed answer first.');
    return q.multiple?[...new Set(values)]:values[0];
  }
  if(typeof value!=='string'||!value.trim()||value.length>2000)throw Error('Review your answer before confirming.');
  if(q.kind==='number'){
    const n=Number(value),min=q.field==='graduation_year'?2000:1,max=q.field==='graduation_year'?2100:80;
    if(!/^\d+$/.test(value)||!Number.isInteger(n)||n<min||n>max)throw Error(`Enter a whole number between ${min} and ${max}.`);return n;
  }
  if(q.kind==='date'&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value))throw Error('Choose a valid month, day and year.');
  return value.trim();
}
