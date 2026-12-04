# 財 DApp · GitHub Pages 前端预览

红金财神主题的响应式前端，支持桌面与手机。首页保持**不收款、不签名的主网预览**；独立的 [测试网 DApp](https://cai888-alt.github.io/cai-dapp/testnet/dapp/) 已接入公开 BSC 测试网合约，仅使用无实际价值的 tBNB（链 ID 97）。主网尚未部署。

## 已完成

- 公众预览、标准测试网 DApp、加速 DApp 及各自规则页支持简体中文、繁體中文、English、日本語、한국어。右上角选择语言，本机记住选择；切换不重建钱包或推荐确认表单。管理工具保持原语言。
- 财神采用分层光影、景深与桌面鼠标视差。香未点燃时没有火光和烟雾；参与确认后香头发亮、烟雾持续上升。标准版按北京时间零点熄灭，加速版按一分钟周期熄灭。旧区块不能重新点亮已过期的香；新资格仍需链上核验。减少动态效果的系统设置会停用视差和循环烟雾。
- 独立 [30 分钟加速测试入口](https://cai888-alt.github.io/cai-dapp/testnet/fast/)：只在链 97 部署新的 `CaiMiningFast`，每期 1 分钟、期末后锁定 30 分钟。原始合约不修改；新合约需用户手机钱包签名部署和另建 1 tBNB 初始池。部署后页面生成对应财神 DApp 链接，步骤见 [加速测试说明](contracts/FAST_TEST.md)。

- [测试网 DApp](https://cai888-alt.github.io/cai-dapp/testnet/dapp/)：在手机钱包内置浏览器连接，可固定 0.001 tBNB 参与、确认推荐关系、查看真实奖励、逐日或分批领取。页面约每 15 秒读取最新链上数据；同一批统计固定到同一区块。成功回执达到 2 个确认后播放对应音效。首页提供入口。
- 独立 [测试网部署管理工具](https://cai888-alt.github.io/cai-dapp/testnet/) 保持原入口。公开测试网部署、建池、白名单和启动已由项目钱包完成，地址及操作说明见 [测试网说明](contracts/TESTNET.md)。自动化交易始终只在隔离本地链执行。

- Solidity 测试合约：每日挖矿、推荐、白名单、开盘控制、领取铸造和 V2 买币加池。代码及验证范围见 [合约说明](contracts/README.md)。已部署测试网，未完成独立审计。

- 财神像、香炉、点香动画；点香成功播放清脆提示音，每次演示领取成功播放「恭喜发财」男声音频。语音文件随网站提供，不依赖设备是否安装中文声音。
- 原创五声音阶国风轻音乐循环播放。首页和规则页均提供播放/暂停、音效开关、音量和「试听恭喜发财」按钮；领取语音播放时降低背景音乐音量。
- 默认显示「合约尚未部署」，链上统计留空；主动确认进入演示后才显示示例数据。
- 演示每地址每天一次参与、当日结束后锁定 30 天、逐日领取和批量领取。
- 可选推荐人、推荐链接、明确确认、一次性补绑和当天权重加成示例；不自动分配默认推荐人。
- 钱包只读连接：仅获取地址、链 ID 和 BNB 余额。账户或网络变化时清除页面连接。
- 奖励账本、今日预计奖励、参与地址数、总权重、减半计划、供应量与 LP 状态。
- 初始每日奖励额度 10,000 財；自白名单挖矿启动起每 365 天减半：10,000 → 5,000 → 2,500 → 1,250 → 625，第五年起固定 625 財。无人参与日不增发、不滚存。
- 独立 `/admin/` 管理交互演示：两类名单分别校验/去重/批量添加，阶段推进和待处理 BNB 分批处理。公众首页无管理入口。
- `rules.html` 公开规则说明，包括提前买入权限、运营储备无锁仓、初始 LP 尚待项目方锁定等已确认事项。

演示状态只在当前页面内存中保存，刷新或退出后重新进入会重置。跨北京时间自然日只重置当日参与和香火，保留演示奖励记录与已绑定推荐人。不生成真实推荐关系、奖励权益或参与记录。真实测试网状态始终来自合约。

首次访问请点击 **播放音乐**；也可直接点击 **试听恭喜发财** 检查设备声音。背景音乐不强制自动播放，这是为适配浏览器的用户手势要求。音量与音效开关记在本机浏览器中，刷新后背景音乐需要重新点击播放。切到后台时暂停音频。若依然听不到，请检查系统音量和浏览器标签页是否静音。机制参考 [Chrome 自动播放说明](https://developer.chrome.com/blog/autoplay)。

## 本地运行

需要 Node.js 22 或更高版本。前端及核心检查不需要安装依赖。

```sh
node scripts/serve.mjs
```

浏览器打开 <http://127.0.0.1:4173/>；独立管理预览在 <http://127.0.0.1:4173/admin/>。请通过 HTTP 服务运行，直接双击 HTML 文件不能可靠加载 ES modules。

```sh
node scripts/check.mjs
node --test tests/core.test.mjs
node scripts/build.mjs
```

输出静态网站到 `dist/`。金额计算使用 `BigInt`，不是浮点数。测试覆盖北京时间日界、奖励解锁、减半、最小单位舍入、领取一致性和处理限额。

五语和香火检查：先依次运行 `pnpm build`、`pnpm build:testnet`、`pnpm build:testnet-dapp`、`pnpm build:fast`（测试网合约产物需已编译），然后 `pnpm test:experience`。检查五种语言、320–1440px 布局、弹窗输入与同意状态、规则翻译、语言保存、北京时间零点及加速周期。`pnpm test:dapp-browser` 还在隔离本地链检查真实账户切换、零点 RPC 中断及旧区块不重燃；不会发送公开链交易。翻译目录在 `frontend/locales/`，每行顺序是简体、繁体、英文、日文、韩文；占位符必须保持一致。

浏览器端检查使用 Playwright；安装或提供现有 Playwright 后运行 `node scripts/smoke.mjs`。可以通过 `PLAYWRIGHT_MODULE` 指定模块目录，通过 `BROWSER_PATH` 指定本机 Chrome/Chromium。测试自动启动独立本地服务，模拟 `/cai-dapp/` 子路径，截图和结果写入 `artifacts/`。模拟钱包只允许三个只读方法，其他请求会使测试失败。声音测试禁用浏览器语音合成，检查实际音频解码、非零音频信号、循环播放、暂停、关闭音效以及两次领取各自触发语音。

## 发布到 GitHub Pages

公开源码仓库：[cai888-alt/cai-dapp](https://github.com/cai888-alt/cai-dapp)。发布分支为 `main`，实际发布结果以 GitHub Actions 的部署任务为准。

1. 将本项目推送到公开仓库 `cai-dapp` 的 `main` 分支。
2. 仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
3. 在 **Actions → Publish DApp preview to GitHub Pages** 运行工作流，或再次推送 `main`。工作流先检查预览边界和计算，再构建发布。
4. 成功后使用 Pages 设置或部署任务输出的实际 URL。普通项目网址格式是 `https://你的GitHub用户名.github.io/cai-dapp/`，管理预览相应为 `/cai-dapp/admin/`。

预览页面的路径均为相对路径，已为 GitHub Pages 项目子目录设计。网站资源自托管，不依赖外部图片 CDN 或字体服务。工作流使用 GitHub 托管 runner，不需要付费服务器。

GitHub Pages 使用范围参见 [官方限制说明](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)。首页维持无收款预览，测试入口只使用没有实际金融价值的测试币；正式主网交易 DApp 的托管与安全审查仍是独立工作。

## 目录

```text
frontend/              主网预览及共享图片、声音、样式
  app.js / core.js     页面交互 / 整数金额与日期计算
  wallet.js           仅只读钱包适配器
  config.js           已确认管理地址及空合约地址
  admin/              独立管理演示
  assets/             财神像与图标
  vendor/             固定版本 ethers 与许可证
scripts/              本地服务、检查、构建、浏览器测试
dapp/                 真实测试网 DApp，构建到 /testnet/dapp/
testnet/              独立测试网部署与管理工具
tests/                关键计算测试
.github/workflows/    GitHub Pages 自动发布
SPEC.md               用户已确认的业务规格
INTEGRATION.md        接入真实合约时需要完成的工作
ASSETS.md             视觉资产来源与生成说明
```

管理、运营储备、初始 LP 钱包按用户配置为 `0x099a540C506690FfE570E9844741747B6B03D331`。代码中没有私钥、助记词或账户令牌，也不需要提供这些信息。

`/admin/` 是独立访问路径，**不是保密或权限控制机制**。静态页面源码可查看；未来所有实际管理权限必须由链上合约校验。
