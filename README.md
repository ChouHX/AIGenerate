# AIGenerate - AI生图工作台

基于 Node.js + React (Vite + Tailwind CSS v4 + shadcn/ui) 的商超海报 AI 并发出图与门店归档系统。

## 功能概览

- 10 家门店独立文件夹管理，自动按门店与有效日期归档
- 多线程并发出图，内置海报压缩（9:16 竖版高清 JPEG）
- 网页端后台系统配置（持久化于 `data/config.json`，无需环境变量）
- 归档记录表格视图（缩略图预览、分页、按日期/时段/类型筛选、一键下载图片）

## 本地开发

```bash
npm install
npm run dev
```

## Docker 部署（端口 8091）

镜像通过 GitHub Actions 自动构建并推送至 `ghcr.io/chouhx/aigenerate:latest`：

```bash
docker compose pull
docker compose up -d
```

服务启动后访问 `http://<服务器IP>:8091`，数据与配置持久化保存在宿主机 `./data` 目录。
