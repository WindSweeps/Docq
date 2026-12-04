export function createSimulationWorker(url) {
  // 单文件入口中的 Blob 已经包含全部依赖，使用经典 Worker 可以从本地文件启动。
  return new Worker(url,{type:url.protocol === 'blob:' ? 'classic' : 'module'});
}
