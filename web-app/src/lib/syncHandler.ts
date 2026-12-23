import { createClient } from '@supabase/supabase-js';

export interface SyncEnv {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SYNC_API_KEY?: string;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-api-key',
    },
  });
}

function getSupabaseAdmin(env: SyncEnv) {
  const url =
    env.NEXT_PUBLIC_SUPABASE_URL || 'https://nqralyrjclvcnszviwhj.supabase.co';
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi pada environment Cloudflare Workers.'
    );
  }
  return createClient(url, serviceKey);
}

function isAuthorized(req: Request, env: SyncEnv): boolean {
  const apiKey = req.headers.get('x-api-key');
  return Boolean(apiKey && env.SYNC_API_KEY && apiKey === env.SYNC_API_KEY);
}

async function recordSyncLog(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  entry: {
    sheet_name: string;
    trigger_source: string;
    rows_processed: number;
    rows_updated: number;
    summary: string;
  }
) {
  try {
    await supabaseAdmin.from('sheet_sync_logs').insert(entry);
  } catch {
    // Logging bersifat non-blocking
  }
}

function cleanCodeStr(val: unknown): string {
  return String(val ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim()
    .toUpperCase();
}

async function runSyncCekRilis(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  items: any[],
  replaceAll: boolean
) {
  const cleaned = items
    .map((raw) => ({
      batch_id: cleanCodeStr(raw?.batch_id),
      product_name: raw?.product_name ? String(raw.product_name).trim() : null,
      status: /\b(release|rilis)\b/i.test(String(raw?.status ?? ''))
        ? 'Release'
        : 'Quarantine',
    }))
    .filter((item) => item.batch_id.length > 0);

  if (cleaned.length === 0) {
    return { synced_references: 0, updated_active_pallets: 0, demoted_to_quarantine: 0 };
  }

  // Kirim satu RPC atomik agar p_replace_all dapat mendemosi batch di luar sheet ke Quarantine secara akurat
  if (replaceAll && cleaned.length <= 10000) {
    const { data, error } = await supabaseAdmin.rpc('rpc_sync_cek_rilis', {
      p_items: cleaned,
      p_replace_all: true,
    });
    if (error) throw new Error(error.message);
    return {
      synced_references: Number(data?.synced_references ?? cleaned.length),
      updated_active_pallets: Number(data?.updated_active_pallets ?? 0),
      demoted_to_quarantine: Number(data?.demoted_to_quarantine ?? 0),
    };
  }

  let totalRefs = 0;
  let totalPallets = 0;
  for (let i = 0; i < cleaned.length; i += 1500) {
    const chunk = cleaned.slice(i, i + 1500);
    const { data, error } = await supabaseAdmin.rpc('rpc_sync_cek_rilis', {
      p_items: chunk,
      p_replace_all: false,
    });
    if (error) throw new Error(error.message);
    totalRefs += Number(data?.synced_references ?? chunk.length);
    totalPallets += Number(data?.updated_active_pallets ?? 0);
  }
  return {
    synced_references: totalRefs,
    updated_active_pallets: totalPallets,
    demoted_to_quarantine: 0,
  };
}

async function runSyncMasterKode(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  items: any[]
) {
  const masterRows: any[] = [];
  const specRows: any[] = [];
  const seen = new Set<string>();

  for (const raw of items) {
    const code = cleanCodeStr(raw?.product_code ?? raw?.unique_code ?? raw?.kode ?? '');
    if (!code || seen.has(code)) continue;
    seen.add(code);

    const productName = String(raw?.product_name ?? raw?.nama ?? code).trim() || code;
    const ibPerOb = Math.max(0, Math.round(Number(raw?.ib_per_ob) || 0));
    const konversi = Math.max(0, Number(raw?.konversi) || 0);
    const kubikasiPerOb = Math.max(0, Number(raw?.kubikasi ?? raw?.kubikasi_per_ob) || 0);
    const hasIbPerBatchField = raw?.ib_per_batch !== undefined && raw?.ib_per_batch !== null;
    const ibPerBatch = Math.max(0, Math.round(Number(raw?.ib_per_batch) || 0));
    const hasIbPerPalletField = raw?.ib_per_pallet !== undefined && raw?.ib_per_pallet !== null;
    const ibPerPallet = Math.max(0, Math.round(Number(raw?.ib_per_pallet) || 0));
    const hasBigmamaField =
      raw?.bigmama_pallets_per_batch !== undefined && raw?.bigmama_pallets_per_batch !== null;
    const bigmamaPalletsPerBatch = Math.max(
      0,
      Math.round((Number(raw?.bigmama_pallets_per_batch) || 0) * 100) / 100
    );
    const defaultPalletQty = Math.min(
      28,
      Math.max(1, Math.round(Number(raw?.default_pallet_qty) || 1))
    );
    const obPerPallet =
      Number(raw?.ob_per_pallet) > 0
        ? Math.round(Number(raw.ob_per_pallet))
        : ibPerOb > 0 && ibPerPallet > 0
        ? Math.max(1, Math.floor(ibPerPallet / ibPerOb))
        : ibPerOb > 0 && konversi > 0
        ? Math.max(1, Math.floor(konversi / ibPerOb))
        : 20;

    masterRows.push({
      unique_code: code,
      product_name: productName,
      default_pallet_qty: defaultPalletQty,
      raw_specs: {
        ib_per_ob: ibPerOb,
        konversi,
        ob_per_pallet: obPerPallet,
        ib_per_batch: ibPerBatch > 0 ? ibPerBatch : null,
        ib_per_pallet: ibPerPallet > 0 ? ibPerPallet : null,
        bigmama_pallets_per_batch:
          bigmamaPalletsPerBatch > 0 ? bigmamaPalletsPerBatch : null,
        kubikasi: kubikasiPerOb > 0 ? kubikasiPerOb : (raw?.kubikasi ?? null),
        bobot_kg: raw?.bobot_kg ?? null,
      },
    });

    specRows.push({
      product_code: code,
      product_name: productName,
      ib_per_ob: ibPerOb,
      ob_per_pallet: obPerPallet,
      kubikasi_per_ob: kubikasiPerOb,
      has_ib_per_batch: hasIbPerBatchField && ibPerBatch > 0,
      ib_per_batch: ibPerBatch,
      has_ib_per_pallet: hasIbPerPalletField && ibPerPallet > 0,
      ib_per_pallet: ibPerPallet,
      has_bigmama_pallets: hasBigmamaField && bigmamaPalletsPerBatch > 0,
      bigmama_pallets_per_batch: bigmamaPalletsPerBatch,
      updated_at: new Date().toISOString(),
    });
  }

  for (let i = 0; i < masterRows.length; i += 200) {
    const { error } = await supabaseAdmin
      .from('master_codes')
      .upsert(masterRows.slice(i, i + 200), { onConflict: 'unique_code' });
    if (error) throw new Error(error.message);
  }

  for (const sp of specRows) {
    const { data: existing } = await supabaseAdmin
      .from('muat_product_specs')
      .select('product_code')
      .eq('product_code', sp.product_code)
      .maybeSingle();

    if (existing) {
      const updatePayload: Record<string, any> = {
        product_name: sp.product_name,
        ib_per_ob: sp.ib_per_ob,
        ob_per_pallet: sp.ob_per_pallet,
        updated_at: sp.updated_at,
      };
      if (sp.kubikasi_per_ob > 0) {
        updatePayload.kubikasi_per_ob = sp.kubikasi_per_ob;
      }
      if (sp.has_ib_per_batch) {
        updatePayload.ib_per_batch = sp.ib_per_batch;
      }
      if (sp.has_ib_per_pallet) {
        updatePayload.ib_per_pallet = sp.ib_per_pallet;
      }
      if (sp.has_bigmama_pallets) {
        updatePayload.bigmama_pallets_per_batch = sp.bigmama_pallets_per_batch;
      }
      await supabaseAdmin
        .from('muat_product_specs')
        .update(updatePayload)
        .eq('product_code', sp.product_code);
    } else {
      await supabaseAdmin.from('muat_product_specs').insert({
        product_code: sp.product_code,
        product_name: sp.product_name,
        ib_per_ob: sp.ib_per_ob,
        ob_per_pallet: sp.ob_per_pallet,
        kubikasi_per_ob: sp.kubikasi_per_ob,
        ib_per_batch: sp.ib_per_batch,
        ib_per_pallet: sp.ib_per_pallet,
        bigmama_pallets_per_batch: sp.bigmama_pallets_per_batch,
        suhu_pengiriman: '30 C',
        so_stock_ob: 0,
        updated_at: sp.updated_at,
      });
    }
  }

  return { synced_master_codes: masterRows.length };
}

export async function handleSyncRequest(req: Request, env: SyncEnv): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-api-key',
      },
    });
  }

  if (req.method === 'GET') {
    try {
      if (!isAuthorized(req, env)) {
        return jsonResponse({ error: 'Unauthorized: API Key tidak valid' }, 401);
      }
      const supabaseAdmin = getSupabaseAdmin(env);
      const { data: logs, error } = await supabaseAdmin
        .from('sheet_sync_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20);

      if (error) {
        return jsonResponse({ error: error.message }, 500);
      }

      return jsonResponse({
        ok: true,
        endpoints: ['cek_rilis', 'pending_so', 'master_kode', 'all'],
        recent_logs: logs || [],
      });
    } catch (err: any) {
      return jsonResponse({ error: err?.message || 'Internal Server Error' }, 500);
    }
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }

  try {
    if (!isAuthorized(req, env)) {
      return jsonResponse({ error: 'Unauthorized: API Key tidak valid' }, 401);
    }

    const body: any = await req.json();
    const supabaseAdmin = getSupabaseAdmin(env);
    const sheet = String(body.sheet || '').trim().toLowerCase();
    const source = String(body.source || 'apps_script').trim();

    if (sheet === 'cek_rilis') {
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) {
        return jsonResponse({ success: true, sheet, message: 'Tidak ada baris Cek Rilis.' });
      }
      const replaceAll = body.replace_all !== false;
      const res = await runSyncCekRilis(supabaseAdmin, items, replaceAll);
      await recordSyncLog(supabaseAdmin, {
        sheet_name: 'cek_rilis',
        trigger_source: source,
        rows_processed: items.length,
        rows_updated: res.updated_active_pallets,
        summary: `Ref status: ${res.synced_references}, Palet rak diperbarui: ${res.updated_active_pallets}, Demosi Qrt: ${res.demoted_to_quarantine}`,
      });
      return jsonResponse({ success: true, sheet, ...res });
    }

    if (sheet === 'pending_so') {
      const items = Array.isArray(body.items) ? body.items : [];
      const replaceAll = body.replace_all !== false;
      const { data, error } = await supabaseAdmin.rpc('rpc_sync_pending_so', {
        p_items: items,
        p_replace_all: replaceAll,
      });
      if (error) {
        return jsonResponse({ error: error.message }, 500);
      }
      await recordSyncLog(supabaseAdmin, {
        sheet_name: 'pending_so',
        trigger_source: source,
        rows_processed: items.length,
        rows_updated: Number(data?.updated_product_specs ?? 0),
        summary: `SO per DC: ${data?.synced_so_rows ?? 0}, Produk diperbarui: ${data?.updated_product_specs ?? 0}`,
      });
      return jsonResponse(data);
    }

    if (sheet === 'kubikasi') {
      // Nonaktif: tujuan DC kini dikelola penuh dari Alokasi PPIC (tidak lagi ditarik dari sheet Kubikasi)
      return jsonResponse({
        success: true,
        sheet,
        disabled: true,
        message:
          'Sync sheet Kubikasi dinonaktifkan karena tujuan DC kini dikelola penuh dari Alokasi PPIC.',
      });
    }

    if (sheet === 'master_kode') {
      const items = Array.isArray(body.items) ? body.items : [];
      const res = await runSyncMasterKode(supabaseAdmin, items);
      await recordSyncLog(supabaseAdmin, {
        sheet_name: 'master_kode',
        trigger_source: source,
        rows_processed: items.length,
        rows_updated: res.synced_master_codes,
        summary: `Master kode & konversi IB/OB diperbarui: ${res.synced_master_codes} produk`,
      });
      return jsonResponse({ success: true, sheet, ...res });
    }

    if (sheet === 'all') {
      const results: Record<string, any> = {};

      if (Array.isArray(body.master_kode) && body.master_kode.length > 0) {
        results.master_kode = await runSyncMasterKode(supabaseAdmin, body.master_kode);
      }
      if (Array.isArray(body.cek_rilis) && body.cek_rilis.length > 0) {
        results.cek_rilis = await runSyncCekRilis(
          supabaseAdmin,
          body.cek_rilis,
          body.replace_all !== false
        );
      }
      if (Array.isArray(body.pending_so)) {
        const { data, error } = await supabaseAdmin.rpc('rpc_sync_pending_so', {
          p_items: body.pending_so,
          p_replace_all: body.replace_all !== false,
        });
        if (error) throw new Error(error.message);
        results.pending_so = data;
      }
      await recordSyncLog(supabaseAdmin, {
        sheet_name: 'all',
        trigger_source: source,
        rows_processed:
          (body.cek_rilis?.length || 0) +
          (body.pending_so?.length || 0) +
          (body.master_kode?.length || 0),
        rows_updated:
          Number(results.cek_rilis?.updated_active_pallets || 0) +
          Number(results.pending_so?.updated_product_specs || 0) +
          Number(results.master_kode?.synced_master_codes || 0),
        summary: `Full Sync: Cek Rilis (${body.cek_rilis?.length || 0}), Pending SO (${body.pending_so?.length || 0}), Master Kode (${body.master_kode?.length || 0})`,
      });

      return jsonResponse({ success: true, sheet: 'all', results });
    }

    const updates = Array.isArray(body.updates) ? body.updates : [];
    if (updates.length === 0) {
      return jsonResponse({
        success: true,
        message: 'Tidak ada data untuk disinkronkan.',
      });
    }

    const { data, error } = await supabaseAdmin.rpc('rpc_sync_batch_metadata', {
      p_items: updates,
    });
    if (error) {
      return jsonResponse({ error: error.message }, 500);
    }

    await recordSyncLog(supabaseAdmin, {
      sheet_name: 'legacy_batch_metadata',
      trigger_source: source,
      rows_processed: updates.length,
      rows_updated: Number(data?.updated_active_pallets ?? 0),
      summary: `Legacy sync: ${data?.synced_references ?? 0} ref, ${data?.updated_active_pallets ?? 0} palet`,
    });

    return jsonResponse(data);
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Internal Server Error' }, 500);
  }
}
