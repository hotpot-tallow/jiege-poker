<p align="center">
  <img src="assets/icon.svg" width="76" height="76" alt="杰哥扑克图标">
</p>

<h1 align="center">♠ 杰哥扑克（Jiege Poker）</h1>

<p align="center">
  轻量、免租服务器的网页版无限注德州扑克好友局（2–9 人远程联机，纯虚拟筹码）
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522.13-339933?logo=node.js&logoColor=white" alt="Node.js >= 22.13">
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111" alt="React 19">
  <img src="https://img.shields.io/badge/Socket.IO-4.8-010101?logo=socket.io&logoColor=white" alt="Socket.IO">
</p>

> **免责声明**：本项目仅用于亲友间线上娱乐与技术学习，全部筹码均为无现金价值的虚拟筹码，严禁用于任何形式的真实货币交易或赌博用途。

---

## ✨ 界面预览

| 桌面端大厅 | 桌面端对局 |
| :---: | :---: |
| <img src="assets/screenshots/desktop-home.png" width="420" alt="桌面端大厅"> | <img src="assets/screenshots/desktop-flop.png" width="420" alt="桌面端对局"> |

| 手机竖屏对局 | 图文新手教程（老手可跳过） | 房间实时聊天 |
| :---: | :---: | :---: |
| <img src="assets/screenshots/phone-flop.png" width="240" alt="手机端牌桌"> | <img src="assets/screenshots/phone-tutorial.png" width="240" alt="图文新手教程"> | <img src="assets/screenshots/phone-chat.png" width="240" alt="房间聊天"> |

---

## 🎯 核心特性

- **完整无限注德州引擎（2–9 人）**：标准盲注与庄家位轮转（含多人转单挑防连续大盲）、翻牌前/翻牌/转牌/河牌四轮下注、多人不同筹码量 All-in **主池与边池拆分结算**、平分底池与牌型高亮展示；经过 10,000+ 手随机模拟并与独立牌型库 `pokersolver` 全量校验。
- **服务端权威发牌，防作弊隔离**：洗牌、发牌、行动校验、结算全部在房主本机服务端完成；底牌按玩家隔离下发，旁观者与对手在摊牌前无法通过抓包/F12 看到他人底牌。
- **手机端深度适配 & 切屏保活**：
  - 竖屏自适应牌桌与单手快捷下注条（`⅓ 池 / ½ 池 / 满池 / 全下`）。
  - WebSocket 优先直连 + 消息压缩 + 60 秒心跳容错 + 切回前台静默探活同步，切微信回消息不易掉线。
  - **房主身份保留**：切屏、刷新、掉线或有新人进房均不会导致房主易主，仅房主主动点「离开房间」才自动移交。
- **图文并茂新手教程**：内置 4 页纯矢量牌面引导（7 选 5 流程、按钮图解、10 种牌型大小图鉴、好友局贴士），首次进入自动弹出，老手一键跳过并永久记忆；对局中随时可一键查阅牌型图鉴。
- **房间实时聊天 & 表情互动**：支持玩家与旁观者实时聊天（内存保留最近 50 条，重连自动补拉未读）、未读角标提醒、轮到出牌自动收起并保留草稿。
- **零外部音频的原创轻爵士 BGM**：内置 Web Audio API 实时合成的背景音乐《夜猫慢拍》与出牌提示音，支持独立开关与音量调节，切后台自动暂停。
- **好友局管理与战绩账本**：房主发码/补码（防止退出重进刷筹码）、移出离线成员、SQLite 本地记录战绩与盈亏账本（含已离桌玩家记录）。
- **零成本公网联机（双隧道可选）**：
  - **国内低延迟加速（推荐）**：一键配置免费 **cpolar 国内节点**，手机直连延迟低。
  - **开箱即用**：内置 **Cloudflare Quick Tunnel**（免注册），可选搭配 Cloudflare Workers + Pages 提供永久固定入口网址与二维码。

---

## 🚀 快速开始

### 环境要求

- **Node.js `>= 22.13`**（需保留 `npm`）

### 方式一：Windows 一键启动（最省事）

1. **本机先体验**：双击 **`本机试玩.bat`**（只监听 `127.0.0.1:3000`，可用普通窗口 + 无痕窗口模拟两名玩家）。
2. **远程邀请朋友开黑**：
   - **（推荐）国内低延迟**：先双击 **`配置国内加速.bat`**，前往 [cpolar 控制台](https://dashboard.cpolar.com/auth) 免费获取 Authtoken 粘贴保存（仅保存在本地 `.local/`，不入库）。
   - 双击 **`启动杰哥扑克.bat`**，自动构建网页、启动本机服务并建立公网通道。
   - 在自动打开的页面里输入昵称、设置房间口令并开房，点击右上角 **「邀请好友」** 把链接或二维码发给朋友，口令单独告知即可。
   - 游戏期间保持启动窗口打开、电脑联网不休眠；散局后按 `Ctrl+C` 关闭即可停止外网入口。

### 方式二：跨平台命令行运行（macOS / Linux / Windows）

```bash
# 1. 安装依赖并构建前端
npm ci
npm run build

# 2. 本机运行（http://127.0.0.1:3000）
npm start

# 3. 开启公网联机（自动优先使用已配置的 cpolar，否则使用 Cloudflare Quick Tunnel）
npm run online
```

> 如需更换默认端口或指定隧道，可通过环境变量/参数控制：
> - 更换端口：`PORT=3100 npm run online`（PowerShell：`$env:PORT='3100'; npm run online`）
> - 强制切换隧道：`node --import tsx app/main.ts --online --tunnel=cloudflare` 或 `--tunnel=cpolar`

---

## 🌐 固定大厅入口（可选进阶）

如果不希望每次重启更换临时网址，项目还包含一个极轻量的 **Cloudflare Workers + Pages 固定跳转入口**（代码位于 `gateway/` 与 `pages/`）：

- 只保存当前在线牌桌的隧道地址与随机实例 ID，不保存任何房间、密码、底牌或战绩。
- 启动联机时由本地自动刷新指向；电脑关机或停止服务后，访问固定网址会展示「等待开桌」提示页。
- 首次部署可在完成 `gateway/` 的 Worker 部署后，在 Windows 上双击 **`首次启用Pages.bat`** 一键发布 Pages 入口并生成固定二维码。
- 本机私密配置全部存放在 `.local/`（已在 `.gitignore` 中忽略），包括 `worker-key.json`、`cpolar/cpolar.yml`、`results.sqlite` 等，**请勿将 `.local/` 目录对外分享**。

---

## 🧩 项目结构

```text
├── engine/      # 纯规则德州扑克引擎（发牌、行动校验、主池/边池结算、7选5比牌）
├── server/      # Socket.IO 房间管理、防作弊状态脱敏、聊天、房主保活、SQLite 战绩
├── client/      # React 19 前端牌桌、图文新手教程、房间聊天、WebAudio 轻爵士 BGM
├── shared/      # 前后端共享的 TypeScript 协议与游戏状态类型
├── app/         # Express + Socket.IO 服务端入口、cpolar / Cloudflare 隧道管理
├── gateway/     # 可选的 Cloudflare Worker 固定入口跳转服务
├── pages/       # 可选的 Cloudflare Pages Service Binding 入口与安装脚本
├── scripts/     # 启动与国内加速配置脚本
├── tests/       # 单元、多人联机、HTTP 边界、10,000 手随机模拟与 Playwright 浏览器验收
└── designs/     # 早期静态美术原型参考（不参与生产构建）
```

---

## 🧪 开发与自动化测试

```bash
npm run check                 # TypeScript 类型检查
npm run build                 # Vite 构建生产前端
npm test                      # 运行全部 61 项引擎、房间、联机与 HTTP 单元测试
npm run test:rules            # 随机模拟 10,000 手牌并与 pokersolver 对照验证
npm run test:ui               # Playwright 无头浏览器端到端验收（桌面/平板/手机、教程、聊天、BGM、九人局）
npm test --prefix gateway     # 本地 Miniflare 验证固定入口权限、跳转与停机页
npm run test:online           # 公网隧道端到端冒烟测试
```

---

## 📋 联机规则小贴士

- **发码与补码**：第一手开局前入座自动发放初始筹码；第一手开始后新入座、重进或筹码归零的玩家，需由房主在两手之间打开「成员管理」发码/补码。
- **断网与主动离桌**：断网会保留座位并继续倒计时（超时能过牌则过牌，否则自动弃牌）；主动点击「离开房间」将立即弃牌（已全下则照常参与摊牌结算）。
- **房主移交与自动回收**：房主断网/切屏不会丢失权限；主动离桌时优先移交给在线入座玩家。全部成员离线满 30 分钟后自动回收房间。
- **数据隐私**：本机 `.local/results.sqlite` 仅保存每手结算的昵称与筹码变动，不记录底牌、房间口令或聊天内容。
