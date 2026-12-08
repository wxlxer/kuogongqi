// EdgeOne 入口：文件路由 cloud-functions/api/[[default]].js 对应 /api/*。
// 业务路由完全复用 _lib/router.mjs，平台差异只在这里和 Blob 适配层。
import { getStore } from '@edgeone/pages-blob';
import { createEdgeHandler } from '../_lib/edge-handler.mjs';

const store = getStore({ name: 'kuogongqi', consistency: 'strong' });
let configuredOrigin = '';
const handle = createEdgeHandler({ store, origin: () => configuredOrigin });

export async function onRequest(context) {
  configuredOrigin = context?.env?.APP_ORIGIN ?? '';
  return handle(context.request);
}
