import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { createDatabase, runMigrations } from '../db/database';
import { signAccessToken } from '../auth/security';
import { createApiRouter } from './api';

async function setup(t: import('node:test').TestContext) {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const server = express().use(express.json()).use(createApiRouter(db)).listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    db.close();
  });
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const url = 'http://127.0.0.1:' + addr.port + '/hiring';
  function client(name: string) {
    const email = name + '@example.com';
    const id = Number(
      db.prepare("INSERT INTO users(email,full_name,password_hash) VALUES (?,?,'unused')").run(email, name)
        .lastInsertRowid,
    );
    const token = signAccessToken({ id, email, isAdmin: false });
    return async (path = '', method = 'GET', body?: unknown) => {
      const response = await fetch(url + path, {
        method,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: response.status, data: await response.json() };
    };
  }
  const owner = client('owner'),
    applicant = client('applicant'),
    outsider = client('outsider');
  const brief = {
    company: 'Example',
    title: 'Engineer',
    location: 'Remote',
    pay: '£60k',
    description: 'Build APIs',
    skills: ['Python', 'SQL'],
  };
  const created = await owner('/roles', 'POST', brief);
  assert.equal(created.status, 201);
  const path = '/roles/' + created.data.code;
  const sample = { skill: 'Python', contribution: 'Built APIs', url: 'https://example.com/demo' };
  const payload = { samples: [sample], consent: true };
  return { url, owner, applicant, outsider, path, payload, sample, brief };
}

test('role links expose only the brief and require consent for a single valid submission', async (t) => {
  const { url, owner, applicant, outsider, path, payload, sample, brief } = await setup(t);
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await owner('/roles', 'POST', { ...brief, skills: ['Go', 'go'] })).status, 400);
  assert.equal((await outsider(path, 'PATCH', { open: false })).status, 404);
  const apply = path + '/apply';
  assert.equal((await owner(apply, 'POST', payload)).status, 409);
  assert.equal((await applicant(apply, 'POST', { ...payload, consent: false })).status, 400);
  for (const bad of [{ skill: 'Java' }, { url: 'javascript:void(0)' }, { url: 'http://example.com' }]) {
    assert.equal(
      (await applicant(apply, 'POST', { consent: true, samples: [{ ...sample, ...bad }] })).status,
      400,
    );
  }
  assert.equal((await applicant(apply, 'POST', payload)).status, 201);
  assert.equal((await applicant(apply, 'POST', payload)).status, 409);
  assert.deepEqual((await outsider()).data, { owned: [], received: [], sent: [] });
  const summary = await (await fetch(url + path)).json();
  assert.deepEqual(summary, { ...brief, open: true, code: path.split('/').pop() });
  const result = (await owner()).data;
  assert.equal(result.received.length, 1);
  assert.equal(result.received[0].name, 'applicant');
  assert.ok(!JSON.stringify(result).includes('@example.com'));
  assert.equal((await owner(path, 'PATCH', { open: false })).status, 200);
  assert.equal((await outsider(apply, 'POST', payload)).status, 409);
  assert.equal((await owner(path, 'PATCH', { open: true })).status, 200);
  assert.equal((await outsider(apply, 'POST', payload)).status, 201);
});

test('only role owner can review and only the applicant can reply or remove work', async (t) => {
  const { owner, applicant, outsider, path, payload } = await setup(t);
  await applicant(path + '/apply', 'POST', payload);
  const entry = '/submissions/' + (await owner()).data.received[0].id;
  const invite = { status: 'invited', note: 'Monday at noon UTC' };
  const accept = { status: 'accepted' };
  assert.equal((await outsider(entry, 'PATCH', invite)).status, 409);
  assert.equal((await applicant(entry, 'PATCH', invite)).status, 409);
  assert.equal((await applicant(entry, 'PATCH', accept)).status, 409);
  assert.equal((await owner(entry, 'PATCH', { status: 'shortlisted', note: '' })).status, 200);
  assert.equal((await owner(entry, 'PATCH', { status: 'invited', note: '' })).status, 400);
  assert.equal((await owner(entry, 'PATCH', invite)).status, 200);
  assert.equal((await applicant()).data.sent[0].note, invite.note);
  assert.equal((await outsider(entry, 'PATCH', accept)).status, 409);
  assert.equal((await applicant(entry, 'PATCH', accept)).status, 200);
  assert.equal((await owner()).data.received[0].status, 'accepted');
  assert.equal((await owner(entry, 'PATCH', invite)).status, 409);
  assert.equal((await outsider(entry, 'DELETE')).status, 404);
  assert.equal((await applicant(entry, 'DELETE')).status, 200);
  assert.deepEqual((await owner()).data.received, []);
  assert.deepEqual((await applicant()).data.sent, []);
});
