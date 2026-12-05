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
console.log('PASS: recorded degree equivalence, exact variants, branch, unrelated profiles, incomplete records, and institution exclusion')
