import './resolve-paths'
import assert from 'node:assert/strict'
import { assessEducationRequirement as assess, assessEducationLines as lines } from '../lib/optimizer/v3/educationEvidence'

const controls = [{ degree: 'B.Tech', field_of_study: 'Electronics & Communication Engineering' }]
assert.equal(assess(controls, 'Bachelor of Technology').status, 'met')
assert.equal(assess(controls, 'Engineering bachelor’s degree').status, 'met')
assert.equal(assess(controls, 'B.E.').status, 'unmet')
assert.equal(assess(controls, 'B.E. or equivalent').status, 'met')
assert.equal(assess(controls, 'Bachelor of Technology in Civil Engineering').reason, 'different_specialization')
assert.equal(assess([{ degree: 'B.Tech in Mechanical Engineering' }], 'B.Tech in Mechanical or Electrical Engineering').status, 'met')
assert.equal(assess([{ degree: 'B.Tech', field_of_study: 'Electrical Engineering' }], 'Bachelor of Engineering in Mechanical or Bachelor of Technology in Electrical').status, 'met')
assert.equal(assess([{ degree: 'B.Tech' }], 'B.Tech in Civil Engineering').status, 'unknown')
assert.equal(assess([{ degree: 'B.Tech' }], 'B.Tech in Mechatronics').status, 'unknown')
assert.equal(assess([{ degree: 'B.Tech', field_of_study: 'Pursuing mechanical engineering' }], 'B.Tech').status, 'unknown')
assert.equal(assess([{ degree: 'Bachelor of Commerce' }], 'Engineering bachelor’s degree').status, 'unmet')
assert.equal(assess([{ degree: 'Bachelor of Commerce' }], 'B.Com').status, 'met')
assert.equal(lines(['B.Tech in Electrical Engineering — Civil Engineering Institute'], 'B.Tech in Civil Engineering').status, 'unmet')
assert.equal(lines(['B.Tech in Electronics and Communication Engineering — Test University'], 'Bachelor of Technology in Electronics & Communication Engineering').status, 'met')
assert.equal(lines([], 'B.Tech').status, 'unknown')
assert.equal(assess(controls, 'B.E. or equivalent in Mechanical Engineering').status, 'unmet')
assert.equal(assess(controls, 'B.E. or equivalent in ECE').status, 'met')
assert.equal(assess([{ degree: 'B.Sc. Computer Science' }], 'Engineering bachelor’s degree').status, 'unmet')
assert.equal(assess([{ degree: 'B.Tech' },{ degree: 'B.Com', field_of_study: 'Civil Engineering' }], 'B.Tech in Civil Engineering').status, 'unknown')
assert.equal(lines(['Master of Public Health — Test University'], 'Master of Public Health required').status, 'met')
assert.equal(lines(['MBBS — Example Medical College'], 'MBBS').status, 'met')
assert.equal(lines(['Pursuing Master of Public Health — Test University'], 'Master of Public Health').status, 'unknown')
assert.equal(lines(['Master of Public Health Administration — Test University'], 'Master of Public Health').status, 'unknown')
assert.equal(assess([{ degree: 'B.Tech', field_of_study: 'Mechatronics' }], 'B.Tech in Mechatronics').status, 'met')
assert.equal(assess([{degree:'B.Tech'}], 'B.Tech and MBA').status, 'unknown')
assert.equal(lines(['Bachelor of Science in Electrical Technology'], 'Bachelor’s degree in Engineering').status, 'unmet')
const aramco = "Bachelor’s degree in Instrumentation Engineering, Control Engineering, or equivalent"
assert.deepEqual(assess(controls,aramco,true),{status:'unknown',evidence:'B.Tech — Electronics & Communication Engineering',reason:'employer_equivalence'})
assert.equal(assess([{degree:'B.Tech',field_of_study:'Control Engineering'}],aramco,true).status,'met')
assert.equal(assess([{degree:'B.Tech',field_of_study:'Instrumentation Engineering'}],aramco,true).status,'met')
assert.notEqual(assess([{degree:'B.Com',field_of_study:'Commerce'}],aramco,true).reason,'employer_equivalence')
assert.equal(assess(controls,'Bachelor’s degree in Instrumentation Engineering',true).status,'unmet')
console.log('PASS: recorded degree equivalence, exact variants, branch, unrelated profiles, incomplete records, and institution exclusion')

// Version 2 preserved for saved scores; only version 3 interprets this invitation.
const related = "Bachelor's degree in Instrumentation, Electrical, or a related Engineering field"
assert.equal(assess(controls, related, true, true).reason, 'employer_equivalence')
assert.notEqual(assess(controls, related, true, false).reason, 'employer_equivalence')
