# 护小记（NurNote）部署与安卓 APK 自动编译指南

## 一、部署后端服务（供网页版 + 安卓 APK 调用 AI）

在你的服务器上克隆仓库后，任选一种方式启动：

### 方式 1：Docker 一键启动（推荐）
```bash
docker build -t nurnote .
docker run -d --name nurnote --restart unless-stopped \
  -p 3000:3000 \
  -e DEEPSEEK_API_KEY="你的DeepSeek密钥" \
  nurnote
```

### 方式 2：Node.js 直接启动
```bash
cp .env.example .env
# 编辑 .env 填入 DEEPSEEK_API_KEY
npm install
npm run build
NODE_ENV=production npx tsx server.ts
```

启动后浏览器访问 `http://你的服务器地址:3000/api/health`，看到 `"textProvider":"deepseek","textModel":"deepseek-flash"` 即表示成功。

---

## 二、GitHub Release 自动编译安卓 APK

1. 打开你的 GitHub 仓库 → **Settings → Secrets and variables → Actions → New repository secret**：
   - Name 填：`VITE_API_BASE_URL`
   - Secret 填：你的后端访问地址（例如 `https://nurnote.你的域名.com` 或 `http://你的服务器IP:3000`，末尾不要加 `/`）
2. 触发自动编译（两种方式任选）：
   - **正式发版（推荐）**：在 GitHub 仓库右侧点 **Releases → Draft a new release** → 新建 Tag（如 `v1.0.0`）→ 点击 **Publish release**。等待约 2~3 分钟，页面下方会自动出现 `NurNote-v1.0.0.apk` 下载链接。
   - **手动测试打包**：打开仓库顶部的 **Actions → Build & Release Android APK → Run workflow**，可临时填入后端地址直接编译并在页面底部 Artifacts 里下载 APK。

> 注：未配置正式签名密钥时会自动生成可直接安装的 APK；如需后续发布正式签名版，在 GitHub Secrets 中补充 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` 即可。
