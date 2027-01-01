import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // 路线 B 预留钩子 1：相对路径构建，保证 dist/ 可直接塞进鸿蒙 .hap 的 rawfile/ 目录离线运行
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      workbox: {
        // 关键提速：忽略 ?nfc= 参数，让所有带 ?nfc=xxx 的刷卡链接 100% 瞬间命中本地缓存的 index.html
        ignoreURLParametersMatching: [/^nfc$/, /^utm_/, /^fbclid$/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
      manifest: {
        name: 'TimeCraft 时光匠',
        short_name: 'TimeCraft',
        description: '家庭可控时间统筹、NFC 无感记录与积分规划工具',
        theme_color: '#0f172a',
        background_color: '#f8fafc',
        display: 'standalone',
        lang: 'zh-CN',
        icons: [
          {
            src: './icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
});
