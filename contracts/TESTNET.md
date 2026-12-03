# 手机钱包测试网操作

本页记录 BSC/PancakeSwap 联调、公开测试网部署和手机入口。**已部署 BSC 测试网，主网尚未部署。** 自动化测试仍只在隔离本地链执行；公开部署由用户手机钱包签名完成，并经公开 RPC 核验。

## 已部署的测试网 DApp

需要快速验证手机领取时，使用独立 [30 分钟加速测试入口](https://cai888-alt.github.io/cai-dapp/testnet/fast/)，操作和时间差异见 [加速测试说明](FAST_TEST.md)。这是新的合约和池，原测试网的奖励锁定不会被修改。

手机钱包内置浏览器打开 [财神测试网 DApp](https://cai888-alt.github.io/cai-dapp/testnet/dapp/)，连接钱包并切换 BSC 测试网（97）。首页也有“进入测试网 DApp”入口。参与只用 0.001 tBNB 测试币，加链上 Gas；推荐关系须明确确认，允许不绑定。逐日领取与每笔最多 100 日的批量领取已接入。

| 项目 | 地址 / 记录 |
| --- | --- |
| 挖矿合约 | `0xB97d55129c8591A4d713BA8a36221c77F61EA3fa` |
| 財代币 | `0x53ef37535826570D0dCBa284F6548FB29fd8677e` |
| PancakeSwap V2 池 | `0x0ccD17735E9eE3fB5EfEbe54bbBc50aCA589610e` |
| 价格参考 | `0x12d5CCa4b3dCb98887d7F28BC6a31eda2F0DBcf5` |
| 部署区块 | 146075079 |
| 启动时间 | 2026-12-03 00:00:00 北京时间（1796227200） |

[部署交易](https://testnet.bscscan.com/tx/0xe6c43a83d892fdae52c2e7832bc93070a7a08caf3c0c7506c043cbd8d1032b4b)及[初始化池交易](https://testnet.bscscan.com/tx/0x399788ee2af88155be4783b96f0e8cd612278a7dcacf0780fe8d2f0b509f6223)已核验。2026-12-02 23:32 北京时间只读检查区块 146153544：池内 1 tBNB + 100 万財，初始 LP 在指定项目钱包，仍为准备阶段。DApp 的阶段、余额和统计每次从链上更新，不使用本文快照充当实时值。

项目钱包已添加挖矿白名单。启动后其他钱包仍需单独获得白名单资格，直到管理员开启大众挖矿。参与日结束后锁定 30 天；测试网不能跳过真实等待时间。

界面保留财神、点香、背景音乐与“恭喜发财”语音。点香和领取成功提示只在对应交易达到 2 个确认后触发。首次进入需点击播放音乐；钱包账户变化会清空旧账户展示。页面分别标明精确个人权益、全网预算上界和真实已铸造供应，初始 LP 不标作已锁定。

## 手机入口

用手机钱包的内置浏览器打开：

https://cai888-alt.github.io/cai-dapp/testnet/

这是独立的开发测试管理入口，仅接受 BSC 测试网，链 ID **97**。普通参与使用上方 `/testnet/dapp/`。已有部署无需再次部署或建池；以下步骤记录首次部署流程。首页继续作为不收款预览。没有钱包内置浏览器时，页面显示连接说明；不会要求输入私钥或助记词。

1. 连接钱包并切换 BSC 测试网。部署账户应为 `0x099a540C506690FfE570E9844741747B6B03D331`。
2. 准备 tBNB 测试币。部署只需支付测试网 Gas，可先部署；初始化池另需 **1 tBNB**，应再留一些测试币用于 Gas、参与和其他操作。
3. 点击“部署到测试网”，在手机钱包确认。页面显示测试合约地址及交易链接；下载部署记录保存。部署过程中关闭页面，可用交易哈希恢复，避免重复部署。
4. tBNB 足够后点击“初始化池”，确认 **1 tBNB + 100 万財** 的测试池交易。初始 LP 到指定项目钱包；后续参与产生的 LP 发往永久锁定地址。
5. 添加挖矿白名单，安排未来北京时间 00:00 启动。提前买入名单独立添加，地址不会自动获得另一种资格。
6. 启动后测试 0.001 tBNB 参与。管理员可先开放大众挖矿，再开放交易。

这些是公开测试网的实际交易，时间不能快进。30 天领取边界已在本地快进环境验证；公开测试网必须真实经过“参与日结束 + 30 天”。

## 测试币来源

[BNB Chain 官方水龙头](https://www.bnbchain.org/en/testnet-faucet)提供测试币；领取门槛与额度可能变化，以官方页面为准。项目钱包现已补足测试币并完成建池，不再沿用早期零余额检查结果。

[官方测试币说明](https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/)还列出了官方支持渠道和其他水龙头。开发者需要较多测试币时，官方水龙头 FAQ 提供支持渠道申请方式。tBNB 只用于测试、没有实际金融价值；测试币领取结果需以链上余额为准。

## 部署校验

手机页面使用编译产物生成部署交易，不保管签名密钥。所有发送路径同时检查当前链 ID 和交易中的链 ID，固定为 97。切换账户或网络会清空连接状态。

- 固定管理员、储备、初始 LP 持有人和 PancakeSwap 测试路由。
- 每次发送前检查路由、工厂、WBNB 的代码哈希及路由关联地址。
- 恢复已有部署时核对挖矿、代币、价格参考的运行代码，并核对关联关系；仅忽略编译器明确列出的 immutable 字节位置。
- 部署回执、合约地址和版本标识保存到本机浏览器，支持导出与凭交易哈希恢复。
- 正常参与固定 0.001 tBNB。已经取得当天份额时，页面禁用再次参与按钮。

## 链上核验来源

测试路由来自 [PancakeSwap 官方集成说明](https://github.com/pancakeswap/pancakeswap-ai/blob/main/packages/plugins/pancakeswap-driver/skills/swap-integration/SKILL.md)。RPC 来自 [BNB Chain 官方 RPC 文档](https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/json-rpc-endpoint/)及上述 PancakeSwap 文档。

| 网络 | 路由 | 工厂（链上 factory() 返回值） |
| --- | --- | --- |
| BSC 测试网 97 | `0x9Ac64Cc6e4415144C455BD8E4837Fea55603e5c3` | `0xB7926C0430Afb07AA7DEfDE6DA862aE0Bde767bc` |
| BSC 主网 56，仅供只读/本地测试 | `0x10ED43C718714eb63d5aA57B78B54704E256024E` | `0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73` |

测试网 WBNB 为 `0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd`；主网 WBNB 为 `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c`。两个网络均通过只读 RPC 核验，页面仅打包测试网配置。

## 如何复现联调

```sh
pnpm contracts:compile
node scripts/bsc-preflight.mjs testnet --runtime-fixture
node scripts/bsc-preflight.mjs mainnet --runtime-fixture
pnpm test:bsc-fork
pnpm test:testnet
node scripts/build.mjs
pnpm build:testnet
pnpm build:testnet-dapp
pnpm test:testnet-browser
pnpm test:dapp
pnpm test:dapp-browser
```

真实分叉测试从公共 RPC 读取一个固定区块的状态，所有写操作留在本地。默认测试网使用 publicnode；普通官方节点在测试中出现过历史状态被裁剪的 `missing trie node`。大型批次检查也遇到公共 RPC 长时间停顿，不能据此声称完整分叉检查全部通过。

随后将分叉范围集中到 10 项网络集成场景，并设置超时，在固定区块 **146069482** 全部通过：部署与初始池、阶段与名单、跨减半领取、提前买入及禁止提前卖出、自动买币加池、价格历史不足/过期、现价偏离参考价、Gas 隔离、恶意路由失败、浅池处理上限。主网实际运行代码的本地测试不等同于主网完整分叉。

另有可重复的运行代码测试：读取链上路由、工厂、WBNB 运行代码，验证代码哈希，放入全新的本地状态，再复制工厂的协议费配置。它使用实际 PancakeSwap 代码，**不是完整分叉**。设置环境变量 `CAI_RUNTIME_NETWORK=testnet` 或 `mainnet`，运行 `node --test tests/contracts.test.mjs` 可分别复现；两套各 20 组已通过。初始的 Uniswap V2 兼容测试仍可直接用 `pnpm test:contracts` 运行。

部署管理页面自动化在隔离本地链上通过钱包接口执行了部署、加池、启动、参与、开盘与领取，发送的 9 笔交易都留在本地，8 项检查通过。财神 DApp 新增 12 项浏览器检查通过，涵盖匿名读取、手机钱包指引、主网禁用、推荐确认与补绑叠加、取消交易、重复参与、账户切换、30 天解锁、逐日与批量领取、加池入口、声音与移动布局、RPC 故障；10 笔模拟钱包交易都只在本地链执行。公开测试网已完成部署和建池，真实手机钱包内的 DApp 参与及满期领取仍需用户实际操作；源码验证及独立安全审查尚待完成。

价格参考至少需要 30 分钟观察，超过 2 小时未更新可能需要重新开始观察。更新观察和处理资金分别有按钮，合约不会自动自行发交易。处理暂缓与挖矿资格是不同状态，页面分别提示。

源码验证所需标准 JSON 可直接从测试页面下载。编译器为 Solidity 0.8.30，优化器 200 次，viaIR，Shanghai。挖矿构造参数依次为三个相同的项目钱包地址与测试路由地址；代币、价格参考由挖矿构造函数创建，具体地址以实际部署回执和链上 getter 为准。
