import { handleSyncRequest } from '@/lib/syncHandler';

export async function GET(req: Request) {
  return handleSyncRequest(req, {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SYNC_API_KEY: process.env.SYNC_API_KEY,
  });
}

export async function POST(req: Request) {
  return handleSyncRequest(req, {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SYNC_API_KEY: process.env.SYNC_API_KEY,
  });
}

export async function OPTIONS(req: Request) {
  return handleSyncRequest(req, {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SYNC_API_KEY: process.env.SYNC_API_KEY,
  });
}
