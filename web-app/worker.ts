import { handleSyncRequest, type SyncEnv } from './src/lib/syncHandler';

interface CloudflareAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

interface CloudflareWorkerEnv extends SyncEnv {
  ASSETS: CloudflareAssetsBinding;
}

const worker = {
  async fetch(request: Request, env: CloudflareWorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/sync' || url.pathname === '/api/sync/') {
      return handleSyncRequest(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};

export default worker;
