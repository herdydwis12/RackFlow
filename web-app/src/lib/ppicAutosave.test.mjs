import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareBatchRowAZ,
  compareProductCodeAZ,
  computeBatchDcSwitchDeltas,
  computePpicAllocationDeltas,
  hasPendingDraftChanges,
} from './ppicAutosave.ts';

test('compareProductCodeAZ sorts product codes strictly A-Z regardless of case', () => {
  const sorted = ['TVTC5', 'TCEFX', 'TPARC', 'ALFA1', 'talfa', 'BBOX1'].sort(
    compareProductCodeAZ
  );
  assert.deepEqual(sorted, ['ALFA1', 'BBOX1', 'talfa', 'TCEFX', 'TPARC', 'TVTC5']);
});

test('hasPendingDraftChanges detects real changes and ignores revert to baseline', () => {
  const baseline = { DC1: 1000, DC2: 0, DC3: 500, STUFFING: 0 };
  assert.equal(
    hasPendingDraftChanges({ DC1: '1000', DC2: '', DC3: '500', STUFFING: '0' }, baseline),
    false
  );
  assert.equal(
    hasPendingDraftChanges({ DC1: '1200', DC2: '', DC3: '500', STUFFING: '' }, baseline),
    true
  );
});

test('computePpicAllocationDeltas calculates incremental deltas without double-counting on sequential edits', () => {
  // First autosave: DC1 0 -> 1000, DC2 0 -> 500
  const first = computePpicAllocationDeltas({
    entryDate: '2026-12-21',
    productCode: 'TVTC5',
    productName: 'VITAMIN C',
    avgIbPerBatch: 1000,
    draft: { DC1: '1000', DC2: '500', DC3: '', STUFFING: '' },
    baselineIb: { DC1: 0, DC2: 0, DC3: 0, STUFFING: 0 },
    baselineBatches: { DC1: 0, DC2: 0, DC3: 0, STUFFING: 0 },
    createdBy: 'PPIC',
    createdById: 'u1',
  });
  assert.equal(first.inserts.length, 2);
  assert.equal(first.inserts[0].destination, 'DC1');
  assert.equal(first.inserts[0].delta_ib, 1000);
  assert.equal(first.inserts[0].entry_type, 'ALLOCATE');
  assert.equal(first.inserts[1].destination, 'DC2');
  assert.equal(first.inserts[1].delta_ib, 500);
  assert.equal(first.primaryDc, 'DC1');

  // Second autosave right after: user edits DC1 to 1500 and clears DC2 to 0
  const second = computePpicAllocationDeltas({
    entryDate: '2026-12-21',
    productCode: 'TVTC5',
    productName: 'VITAMIN C',
    avgIbPerBatch: 1000,
    draft: { DC1: '1500', DC2: '', DC3: '', STUFFING: '' },
    baselineIb: first.nextBaselineIb,
    baselineBatches: first.nextBaselineBatches,
    createdBy: 'PPIC',
    createdById: 'u1',
  });
  assert.equal(second.inserts.length, 2);
  assert.equal(second.inserts[0].destination, 'DC1');
  assert.equal(second.inserts[0].delta_ib, 500); // 1000 + 500 = 1500 (no double-count!)
  assert.equal(second.inserts[0].entry_type, 'ALLOCATE');
  assert.equal(second.inserts[1].destination, 'DC2');
  assert.equal(second.inserts[1].delta_ib, -500); // 500 - 500 = 0
  assert.equal(second.inserts[1].entry_type, 'ADJUST');
  assert.equal(second.inserts[1].delta_batches, -1);
});

test('compareBatchRowAZ sorts strictly A-Z by productCode then batchId', () => {
  const rows = [
    { productCode: 'TVTC5', batchId: 'HTVTC526002' },
    { productCode: 'TCEFX', batchId: 'HTCEFX26002' },
    { productCode: 'TVTC5', batchId: 'HTVTC526001' },
    { productCode: 'TCEFX', batchId: 'HTCEFX26001' },
  ].sort(compareBatchRowAZ);
  assert.deepEqual(
    rows.map((r) => r.batchId),
    ['HTCEFX26001', 'HTCEFX26002', 'HTVTC526001', 'HTVTC526002']
  );
});

test('computeBatchDcSwitchDeltas assigns, switches DC, and unassigns safely without negative drift', () => {
  const base0 = { DC1: 0, DC2: 0, DC3: 0, STUFFING: 0 };
  // Assign batch -> DC1
  const s1 = computeBatchDcSwitchDeltas({
    entryDate: '2026-12-21',
    productCode: 'TVTC5',
    productName: 'VITAMIN C',
    batchId: 'HTVTC526001',
    batchIb: 4000,
    prevDc: null,
    nextDc: 'DC1',
    baselineIb: base0,
    baselineBatches: base0,
    createdBy: 'PPIC',
    createdById: 'u1',
  });
  assert.equal(s1.inserts.length, 1);
  assert.equal(s1.inserts[0].destination, 'DC1');
  assert.equal(s1.inserts[0].delta_ib, 4000);
  assert.equal(s1.inserts[0].ref_doc_code, 'HTVTC526001');
  assert.equal(s1.nextBaselineIb.DC1, 4000);

  // Switch DC1 -> DC2
  const s2 = computeBatchDcSwitchDeltas({
    entryDate: '2026-12-21',
    productCode: 'TVTC5',
    productName: 'VITAMIN C',
    batchId: 'HTVTC526001',
    batchIb: 4000,
    prevDc: 'DC1',
    nextDc: 'DC2',
    baselineIb: s1.nextBaselineIb,
    baselineBatches: s1.nextBaselineBatches,
    createdBy: 'PPIC',
    createdById: 'u1',
  });
  assert.equal(s2.inserts.length, 2);
  assert.equal(s2.inserts[0].destination, 'DC1');
  assert.equal(s2.inserts[0].delta_ib, -4000);
  assert.equal(s2.inserts[1].destination, 'DC2');
  assert.equal(s2.inserts[1].delta_ib, 4000);
  assert.equal(s2.nextBaselineIb.DC1, 0);
  assert.equal(s2.nextBaselineIb.DC2, 4000);

  // Unassign when baseline was manually reduced lower than batchIb -> clamps cleanly to 0
  const s3 = computeBatchDcSwitchDeltas({
    entryDate: '2026-12-21',
    productCode: 'TVTC5',
    productName: 'VITAMIN C',
    batchId: 'HTVTC526001',
    batchIb: 4000,
    prevDc: 'DC2',
    nextDc: null,
    baselineIb: { DC1: 0, DC2: 2000, DC3: 0, STUFFING: 0 },
    baselineBatches: { DC1: 0, DC2: 1, DC3: 0, STUFFING: 0 },
    createdBy: 'PPIC',
    createdById: 'u1',
  });
  assert.equal(s3.inserts.length, 1);
  assert.equal(s3.inserts[0].delta_ib, -2000);
  assert.equal(s3.nextBaselineIb.DC2, 0);
});
