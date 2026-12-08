import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const canonical = name => new URL('../packages/shared/' + name + '.ts', import.meta.url);
const preview = name => new URL('../sites-v122/packages/shared/' + name + '.ts', import.meta.url);

for (const name of ['assignment', 'risk-register', 'form-number', 'money']) {
  test(name + ': both frontends expose the same exports', async () => {
    const [shared, sites] = await Promise.all([import(canonical(name)), import(preview(name))]);
    assert.deepEqual(Object.keys(sites), Object.keys(shared));
    for (const key of Object.keys(shared)) assert.equal(sites[key], shared[key]);
  });
}

for (const name of ['assignment', 'risk-register']) {
  test(name + ': backend contract remains identical', async () => {
    const backend = new URL('../../self-hosted/backend/src/' + name + '.ts', import.meta.url);
    assert.deepEqual(await readFile(backend), await readFile(canonical(name)));
  });
}

test('numeric parsing and formatting preserve Indonesian decimal conventions', async () => {
  const { parseFormNumber } = await import(canonical('form-number'));
  const { parseRupiahInput, formatRupiah } = await import(canonical('money'));
  assert.equal(parseFormNumber('1.234,56'), 1234.56);
  assert.equal(parseFormNumber('1,25', {integer:true}), null);
  assert.equal(parseRupiahInput('Rp 1.234,56'), 1234.56);
  assert.equal(parseRupiahInput('invalid'), null);
  assert.equal(formatRupiah(1234.56), 'Rp 1.234,56');
});

test('risk validation rejects duplicate row IDs', async () => {
  const { riskRegisterSchema } = await import(canonical('risk-register'));
  const row = {id:'demo-row',description:'Synthetic risk',impacts:[],severity:'Sedang',probability:'Rendah',response:''};
  const data = {fields:{},projectId:'demo-project',risks:[row]};
  assert.equal(riskRegisterSchema.safeParse(data).success, true);
  assert.equal(riskRegisterSchema.safeParse({...data,risks:[row,row]}).success, false);
});

test('issued assignments stay immutable', async () => {
  const { prepareAssignment } = await import(canonical('assignment'));
  assert.throws(() => prepareAssignment({}, false, {issued:'true'}, () => 1));
  assert.deepEqual(prepareAssignment({issued:'true'}, false, undefined, () => 1), {});
});
