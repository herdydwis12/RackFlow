import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateKeepItemsByProduct,
  autoAssignBigmama,
  buildTruckSlotsFromCounts,
  computeProductFleetMetrics,
  evaluateFleetFit,
  formatWhatsAppFleetOrder,
  recommendRentalFleet,
} from './fleetPlanner.ts';

test('computeProductFleetMetrics uses Master Kode Col O for Bigmama pallets and Col G for m3', () => {
  const m = computeProductFleetMetrics(7900, {
    ib_per_ob: 50,
    kubikasi_per_ob: 0.05,
    ib_per_batch: 3950, // 2 batches
    bigmama_pallets_per_batch: 4, // Col O: 4 plt Bigmama per batch
    ib_per_pallet: 750,
  });
  assert.equal(m.batchesEquiv, 2);
  assert.equal(m.bigmamaPallets, 8);
  assert.equal(m.palletSource, 'col_o');
  assert.equal(m.obEquiv, 158);
  assert.equal(m.m3, 7.9);
  assert.equal(m.missingKubikasi, false);
});

test('computeProductFleetMetrics avoids floating-point ceil bump on exact batch multiples', () => {
  const m = computeProductFleetMetrics(11850, {
    ib_per_ob: 50,
    kubikasi_per_ob: 0.03,
    ib_per_batch: 3950, // exact 3 batches
    bigmama_pallets_per_batch: 4,
  });
  assert.equal(m.bigmamaPallets, 12);
});

test('autoAssignBigmama fills highest m3/pallet first up to 36 pallets and splits remainder cleanly', () => {
  const assigned = autoAssignBigmama(
    [
      { productCode: 'SMALL', tomorrowPallets: 20, tomorrowM3: 10 }, // 0.5 m3/plt
      { productCode: 'BULKY', tomorrowPallets: 24, tomorrowM3: 36 }, // 1.5 m3/plt
      { productCode: 'MEDUM', tomorrowPallets: 20, tomorrowM3: 20 }, // 1.0 m3/plt
    ],
    36
  );
  assert.deepEqual(assigned, {
    BULKY: 24,
    MEDUM: 12,
  });
});

test('recommendRentalFleet selects optimal CDD / FUSO / BUP combinations', () => {
  assert.equal(recommendRentalFleet(0).status, 'NONE');
  assert.equal(recommendRentalFleet(8.5).status, 'HOLD');

  assert.deepEqual(recommendRentalFleet(13).counts, { cdd: 1, fuso: 0, bup: 0 });
  assert.equal(recommendRentalFleet(13).status, 'FIT');

  assert.deepEqual(recommendRentalFleet(18).counts, { cdd: 0, fuso: 1, bup: 0 });
  assert.equal(recommendRentalFleet(18).status, 'UNDERLOAD');

  assert.deepEqual(recommendRentalFleet(24).counts, { cdd: 0, fuso: 1, bup: 0 });
  assert.equal(recommendRentalFleet(24).status, 'FIT');

  assert.deepEqual(recommendRentalFleet(31).counts, { cdd: 0, fuso: 0, bup: 1 });
  assert.equal(recommendRentalFleet(31).status, 'FIT');

  assert.deepEqual(recommendRentalFleet(38).counts, { cdd: 1, fuso: 1, bup: 0 });
  assert.deepEqual(recommendRentalFleet(60).counts, { cdd: 0, fuso: 1, bup: 1 });
  assert.deepEqual(recommendRentalFleet(70).counts, { cdd: 0, fuso: 0, bup: 2 });
  assert.deepEqual(recommendRentalFleet(140).counts, { cdd: 0, fuso: 0, bup: 4 });
});

test('evaluateFleetFit detects OVERLOAD, UNDERLOAD, and FIT accurately', () => {
  assert.equal(evaluateFleetFit(28, { cdd: 0, fuso: 1, bup: 0 }).status, 'OVERLOAD');
  assert.equal(evaluateFleetFit(16, { cdd: 0, fuso: 1, bup: 0 }).status, 'UNDERLOAD');
  assert.equal(evaluateFleetFit(23, { cdd: 0, fuso: 1, bup: 0 }).status, 'FIT');
});

test('buildTruckSlotsFromCounts and WhatsApp formatter output expected structure', () => {
  const slots = buildTruckSlotsFromCounts('DC1', { bigmama: 1, cdd: 0, fuso: 1, bup: 0 }, 36);
  assert.equal(slots.length, 2);
  assert.equal(slots[0].vehicle_type, 'BIGMAMA');
  assert.equal(slots[0].max_pallets, 36);
  assert.equal(slots[1].vehicle_type, 'FUSO');
  assert.equal(slots[1].capacity_m3, 24);

  const wa = formatWhatsAppFleetOrder('21/12/2026', [
    {
      dc: 'DC1',
      label: 'DC 1 (Jakarta)',
      bigmamaCount: 1,
      bigmamaPalletsUsed: 36,
      bigmamaMaxPallets: 36,
      bigmamaM3: 32.5,
      rentalM3: 23.4,
      counts: { cdd: 0, fuso: 1, bup: 0 },
    },
  ]);
  assert.match(wa, /ORDER MOBIL PENGIRIMAN \(21\/12\/2026\)/);
  assert.match(wa, /1 Bigmama \+ 1 FUSO/);
  assert.match(wa, /TOTAL SEWA\*: 1 FUSO/);
});

test('aggregateKeepItemsByProduct sums multiple kept batches of the same product cleanly', () => {
  const map = aggregateKeepItemsByProduct([
    { batch_id: 'HTVTC526001', product_code: 'TVTC5', qty_ib: 4000, m3: 2.4, pallets: 4 },
    { batch_id: 'HTVTC526002', product_code: 'TVTC5', qty_ib: 4000, m3: 2.4, pallets: 4 },
    { product_code: 'TPARC', qty_ib: 2000, m3: 1.5 }, // legacy format without batch_id
    { batch_id: 'HTCEFX26001', product_code: 'TCEFX', qty_ib: 0, m3: 0 },
  ]);
  assert.deepEqual(map, {
    TVTC5: 8000,
    TPARC: 2000,
  });
});
