import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, '..');
// hmr 关闭：多个任务同时改文件时，热重载会把正在取图的页面刷掉
export default defineConfig({
  root: here,
  base: './',
  resolve: { alias: [{ find:/^three$/, replacement:'three/webgpu' }] },   // 复用的 src/ 纯逻辑里 import 'three'，统一到 WebGPU 构建，避免两份核心
  server: { hmr:false, port:5195, strictPort:true, host:'127.0.0.1', fs:{ allow:[repo] } },
  build: { target:'es2022', outDir:'dist', emptyOutDir:true, chunkSizeWarningLimit:2500 },
});
