# 摸鱼神器 · 桌面式个人工作收纳盒

这是一个基于 Electron 的 Windows 桌面式个人工作收纳盒。它使用无边框窗口铺满当前屏幕工作区，提供自定义桌面、项目快捷方式、文件夹、底部 Dock、组件和主题配置。

## 已实现

- 无边框桌面窗口，使用当前显示器工作区，不遮挡 Windows 任务栏
- 隐藏普通窗口控制按钮和任务栏按钮，Alt+F4/Ctrl+W 会被拦截
- 自定义 Dock，支持底部、左侧、右侧停靠、显示隐藏、透明度、高度和圆角
- 添加 EXE、文件、图片、文件夹、网址和内部功能入口
- 文件选择器、批量添加、桌面拖拽添加、双击打开
- EXE/文件使用 `shell.openPath`，网址仅允许 `http` 和 `https`
- 项目编辑、重命名、备注、移动到文件夹、创建副本、打开文件位置和删除
- 文件夹快捷方式、文件夹内收纳、拖动项目到文件夹
- 网格吸附和自由布局、图标大小、名称显示、布局锁定、自动保存
- 渐变、纯色、本地图片背景、模糊、暗色遮罩和主题名称
- 时间、日历、待办、快速笔记、最近打开、系统信息组件
- 搜索项目、最近打开记录、配置导出和导入
- 使用 Electron `userData` 保存配置，采用临时文件安全替换和损坏备份恢复
- `contextIsolation: true`、`nodeIntegration: false`，渲染进程只使用 preload 暴露的有限 API

## 开发

```bash
npm install
npm run dev
npm start
npm run build
```

## Windows 打包

```bash
npm run dist
```

默认生成安装版、便携版和未压缩目录到 `release/`。Windows 原生环境可直接生成 NSIS 安装器和便携 EXE。Linux 交叉打包 NSIS 需要预装 `wine`。

只需要跨平台可解压 ZIP 时，可以运行 `npm run dist:zip`。

## 配置位置

配置保存在 Electron 的 `app.getPath('userData')` 目录，文件名为 `desktop-config.json`，备份文件为 `desktop-config.backup.json`。软件只保存原文件路径和项目配置，不复制或上传用户文件。

## 目录

- `main.js` Electron 主进程、窗口、安全 IPC、配置读写和文件打开
- `preload.js` 安全 API 桥接
- `src/index.html` 桌面结构
- `src/styles.css` 桌面、Dock、组件和设置面板样式
- `src/renderer.js` 项目管理、拖拽、主题、组件和交互逻辑
- `scripts/build.js` 构建检查
- `build/icon.ico` Windows 应用图标
