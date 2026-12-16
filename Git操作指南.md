# Git 操作指南

## 环境信息

- **GitHub 仓库**: `https://github.com/Sun-jin0/uniapp-payment.git`
- **本地项目路径**: `F:\Code\uniapp\demo`
- **服务器项目路径**: `/www/wwwroot/uniapp`
- **前端项目目录**: `uni-preset-vue-vite-mp-weixin`
- **后端项目目录**: `backend`
- **管理后台目录**: `backend/admin-panel`

---

## 一、A/B 版本说明（重要）

同一套代码，通过环境变量 `EDITION` 区分两个独立的小程序，每次构建/上传前务必确认版本。

| 版本 | 类型 | 域名 | 小程序 appid | 数据库 |
|---|---|---|---|---|
| **A** | 商业版 | `yizhansa.cn` | `wxde55ff9eaac37a35` | `8.130.86.245` |
| **B** | 个人版 | `yizhancs.cn` | `wx889475050663f9f8` | `139.199.9.132` |

- 微信小程序构建命令（构建日志会打印 `[构建版本] 商业版(a) | appid=... | 域名=...` 供确认）：
  - 商业版 A：`npm run build:mp-weixin:a`
  - 个人版 B：`npm run build:mp-weixin:b`
- 后端 `.env` 里的 `EDITION`、`MYSQL_HOST`、`FRONTEND_URL` 等也要对应改成 A 或 B 的配置。
- A/B 两套服务器各自维护一份 `.env`，不能共用。

---

## 二、本地拉取 / 更新代码（Windows）

```powershell
cd F:\Code\uniapp\demo
git status
git add .
git commit -m "feat: 更新内容"
git push origin main
```

首次克隆到本地：

```powershell
git clone https://github.com/Sun-jin0/uniapp-payment.git
```

---

## 三、本地启动

### 1. 启动后端（端口 3000）

```powershell
cd F:\Code\uniapp\demo\backend
npm install
npm run dev        # nodemon 热更新；或 npm start
```

### 2. 启动管理后台（开发模式，独立端口）

```powershell
cd F:\Code\uniapp\demo\backend\admin-panel
npm install
npm run dev
```

### 3. 启动 H5 小程序页面（开发模式，端口 5173）

```powershell
cd F:\Code\uniapp\demo\uni-preset-vue-vite-mp-weixin
npm install
npm run dev:h5
```

> 本地 H5 开发时，`/api` 和 `/latex` 已通过 `vite.config.js` 代理到 `http://localhost:3000`，需先启动后端。

### 4. 微信小程序（导入微信开发者工具）

```powershell
cd F:\Code\uniapp\demo\uni-preset-vue-vite-mp-weixin

# 商业版 A（开发）
npm run dev:mp-weixin:a
# 个人版 B（开发）
npm run dev:mp-weixin:b
```

构建产物目录：`dist/build/mp-weixin`，在微信开发者工具中导入该目录即可。

---

## 四、服务器拉取代码 + 启动（Linux）

### 1. 拉取最新代码

```bash
cd /www/wwwroot/uniapp
git pull origin main
```

如有本地改动需强制对齐远程：

```bash
git fetch origin
git reset --hard origin/main
```

### 2. 启动 / 重启后端

```bash
cd /www/wwwroot/uniapp/backend
npm install

# 首次启动
pm2 start app.js --name uniapp-backend --update-env

# 重启（修改 .env 后必须加 --update-env 才会重新读取配置）
pm2 restart uniapp-backend --update-env

# 查看日志
pm2 logs uniapp-backend
```

### 3. 构建管理后台

```bash
cd /www/wwwroot/uniapp/backend
npm run admin:build
```

> 产物输出到 `backend/public/admin`，通过 `https://域名/admin-panel/` 访问。

### 4. 部署 H5 小程序页面

```bash
cd /www/wwwroot/uniapp/uni-preset-vue-vite-mp-weixin
npm install
npm run build:h5

# 用 PM2 托管静态文件
pm2 serve dist/build/h5 8080 --name uniapp-h5
```

### 5. 完整的服务器部署流程

```bash
cd /www/wwwroot/uniapp
git pull origin main

# 后端
cd backend
npm install
npm run admin:build
pm2 restart uniapp-backend --update-env

# H5 前端
cd ../uni-preset-vue-vite-mp-weixin
npm install
npm run build:h5
pm2 restart uniapp-h5
```

---

## 五、常见问题

### 1. 推送失败 - 权限不足

```bash
git remote -v   # 确认远程仓库地址是否为 uniapp-payment.git
```

建议使用 Personal Access Token 代替密码。

### 2. 拉取失败 - 本地有冲突

```bash
git status
git fetch origin
git reset --hard origin/main
```

### 3. 提交前查看修改内容

```powershell
git diff
git log --oneline -10
```

### 4. 后端登录返回 500（`secretOrPrivateKey must have a value`）

`.env` 缺少 `JWT_SECRET` / `JWT_EXPIRES_IN`，补齐后执行：

```bash
pm2 restart uniapp-backend --update-env
```
