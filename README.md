<p align="center">
  <img src="./public/favicon.svg" alt="Minit Logo" width="72" height="72" />
</p>

<h1 align="center">Minit</h1>

<p align="center">
  <strong>极简、极速、隐私优先的网页端文件瘦身工具</strong><br/>
  所有图片均在浏览器 WebAssembly 中本地压缩，文件不离开你的设备。
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/WebAssembly-Local_Engine-059669" alt="WebAssembly" />
</p>

---

## 关于 Minit（About）

**Minit**（*Mini it*）是一个面向日常高频场景打造的轻量级文件瘦身工作台。  
当前为 **Phase 1（纯浏览器本地处理）**，专注图片压缩与格式转换，零服务器带宽与算力开销，静态打包即可直接部署到任意域名与 Nginx 服务器；同时在引擎层完整预留了 **Phase 2（服务端异步队列）** 路由接口，后续扩展大体积 PDF、音视频瘦身时前端交互无需重构。

## 核心特性

- **100% 本地隐私处理**：基于 WebAssembly + Web Worker 多线程并发池，图片完全不上传服务器。
- **多渠道快捷导入**：支持拖拽文件、拖入整个文件夹、点击选择以及随时按 `Ctrl + V` 粘贴剪贴板截图；上传前即可预选压缩强度与输出格式。
- **高压缩率编解码矩阵**：内置 MozJPEG、UPNG 色彩量化 + OxiPNG 二次无损优化、WebP、AVIF 与 SVGO 引擎，按需懒加载 WASM，首屏轻量极速。
- **修改即生效 & 防变大兜底**：调整压缩强度、画质滑块或输出格式自动防抖重压（超 20 张大图自动切为手动确认防卡顿）；压缩后体积未缩小自动保留原图。
- **60/120fps 画质分屏对比**：支持左右拖动对比原图与瘦身后细节、`100% / 200%` 放大查看、键盘 `← / →` 连续翻页以及单图画质实时微调。
- **高效导出与工作流集成**：支持一键**复制图片到剪贴板**（直接粘贴进聊天或文档）、单张下载及多图一键打包 `ZIP`。
- **完整控制细节**：支持等比缩小最大宽/高、移除或保留 JPEG EXIF 隐私信息、可选 `.minit` 输出文件名后缀与亮/暗双色主题切换。

## 压缩引擎方案

| 格式 | 本地压缩引擎 | 特点说明 |
| :--- | :--- | :--- |
| **JPG / JPEG** | `@jsquash/jpeg` (MozJPEG WASM) | 渐进式编码与霍夫曼表优化，支持按需剥离或无损保留 EXIF |
| **PNG** | `upng-js` + `@jsquash/oxipng` (WASM) | 98% 以下智能色彩量化叠加无损二次优化；98%+ 走纯无损压缩 |
| **WebP** | `@jsquash/webp` (WASM) | 高压缩率通用网页格式，通常较原图节省 70%~90% |
| **AVIF** | `@jsquash/avif` (WASM) | 新一代极致压缩格式，兼顾编码速度与体积 |
| **SVG** | `svgo/browser` | 去除冗余元数据与注释、优化路径精度，批量转位图时自动保持矢量精简 |

## 本地开发

环境要求：Node.js 20+

```bash
# 安装依赖
npm install

# 启动本地开发服务
npm run dev

# 类型检查与生产构建
npm run build

# 本地预览生产包
npm run preview
```

## 部署指南（静态托管 / Nginx）

运行 `npm run build` 后，将生成的 `dist/` 目录部署到你的服务器静态站点目录即可（WASM 编码器内置单线程兼容回退，**无需**强制配置 COOP/COEP 响应头）：

```nginx
server {
    listen 80;
    server_name your-domain.com;

    root /var/www/minit/dist;
    index index.html;

    # 开启 gzip 压缩 JS / CSS / WASM，大幅加快编解码器加载
    gzip on;
    gzip_min_length 1024;
    gzip_types text/plain text/css application/javascript application/wasm image/svg+xml;

    # 生产级安全响应头（严格 CSP 在浏览器层保证“本地处理、零外传”）
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none';" always;

    location / {
        try_files $uri $uri/ /index.html;
    }

    # 为静态资源与 WASM 启用长缓存
    location /assets/ {
        expires 30d;
        add_header Cache-Control "public, immutable";
    }
}
```

## 架构与演进路线

```text
src/
├── components/        # 顶栏、拖拽上传、右侧设置检查器、任务列表、画质对比弹窗
├── engines/
│   ├── types.ts       # 统一 CompressionEngine / Task 模型（已预留云端队列字段）
│   ├── router.ts      # 引擎路由器（按规则分发至本地 Worker 或云端队列）
│   ├── localEngine.ts # 浏览器 Web Worker 并发调度池
│   └── remoteEngine.ts# Phase 2 服务端异步队列适配器预留入口
├── workers/           # 独立图片解码、缩放与 WASM 编码线程
├── store/             # Zustand 任务队列与配置状态管理
└── utils/             # 文件遍历、EXIF 读写、剪贴板复制与 ZIP 导出
```

- [x] **Phase 1**：纯前端本地图片瘦身（JPG / PNG / WebP / AVIF / SVG）、画质分屏对比、一键复制与 ZIP 打包
- [ ] **Phase 2**：接入服务端异步队列（`RemoteQueueEngine`），扩展大体积 PDF 深度瘦身与音视频压缩
