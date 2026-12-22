import assert from 'node:assert/strict';import test from 'node:test';import fs from 'node:fs';import {validateEvent,classifyEvent,receiptDecision} from './contract.mjs';
const f=JSON.parse(fs.readFileSync(new URL('./events.fixture.json',import.meta.url)));
test('all synthetic fixture events valid',()=>f.forEach(e=>assert.equal(validateEvent(e),true)));
test('walking distance unknown never inferred',()=>assert.equal(classifyEvent(f[1]),'review-missing-distance'));
test('body mass requires explicit permission',()=>{assert.equal(classifyEvent(f[2]),'permission-required');assert.equal(classifyEvent(f[2],{bodyMassOptIn:true}),'review-import')});
test('source deletion is review, not destructive delete',()=>assert.equal(classifyEvent(f[3]),'review-source-deletion'));
test('idempotent same operation, conflicts when content differs',()=>{assert.equal(receiptDecision(f[0],null),'new');assert.equal(receiptDecision(f[0],structuredClone(f[0])),'duplicate');assert.equal(receiptDecision({...f[0],payload:{...f[0].payload,distanceM:1610}},f[0]),'conflict')});
test('invalid payloads, timestamps, version and source rejected',()=>{for(const e of [{...f[0],version:2},{...f[0],source:'other'},{...f[0],operationId:'bad'},{...f[0],eventAt:'2026-02-31T00:00:00.000Z'},{...f[0],payload:{...f[0].payload,distanceM:-1}},{...f[0],payload:{...f[0].payload,distanceM:'100'}},{...f[0],payload:{...f[0].payload,endAt:f[0].eventAt}},{...f[0],payload:{...f[0].payload,location:'private'}}])assert.equal(validateEvent(e),false)});
