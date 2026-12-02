# 手机钱包测试网操作

本页记录 BSC/PancakeSwap 联调与手机部署入口。**尚未在公开测试网或主网部署財合约。** 自动化测试中的合约地址只存在隔离本地链，不能用于真实网络。

## 手机入口

用手机钱包的内置浏览器打开：

https://cai888-alt.github.io/cai-dapp/testnet/

这是独立的开发测试入口，仅接受 BSC 测试网，链 ID **97**。首页继续作为不收款预览。没有钱包内置浏览器时，页面显示连接说明；不会要求输入私钥或助记词。

1. 连接钱包并切换 BSC 测试网。部署账户应为 `0x099a540C506690FfE570E9844741747B6B03D331`。
2. 准备 tBNB 测试币。部署只需支付测试网 Gas，可先部署；初始化池另需 **1 tBNB**，应再留一些测试币用于 Gas、参与和其他操作。
3. 点击“部署到测试网”，在手机钱包确认。页面显示测试合约地址及交易链接；下载部署记录保存。部署过程中关闭页面，可用交易哈希恢复，避免重复部署。
4. tBNB 足够后点击“初始化池”，确认 **1 tBNB + 100 万財** 的测试池交易。初始 LP 到指定项目钱包；后续参与产生的 LP 发往永久锁定地址。
5. 添加挖矿白名单，安排未来北京时间 00:00 启动。提前买入名单独立添加，地址不会自动获得另一种资格。
6. 启动后测试 0.001 tBNB 参与。管理员可先开放大众挖矿，再开放交易。

这些是公开测试网的实际交易，时间不能快进。30 天领取边界已在本地快进环境验证；公开测试网必须真实经过“参与日结束 + 30 天”。

## 测试币来源

[BNB Chain 官方水龙头](https://www.bnbchain.org/en/testnet-faucet)当前显示每 24 小时可领取 0.3 tBNB，并要求同一钱包在 BSC 主网至少持有 0.002 BNB；领取门槛与额度可能变化，以官方页面为准。2026-12-02 只读检查时，指定项目钱包的测试网和主网余额均为 0，因此该网页的余额资格尚不满足。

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
pnpm test:testnet-browser
```

真实分叉测试从公共 RPC 读取一个固定区块的状态，所有写操作留在本地。默认测试网使用 publicnode；普通官方节点在测试中出现过历史状态被裁剪的 `missing trie node`。大型批次检查也遇到公共 RPC 长时间停顿，不能据此声称完整分叉检查全部通过。

随后将分叉范围集中到 10 项网络集成场景，并设置超时，在固定区块 **146069482** 全部通过：部署与初始池、阶段与名单、跨减半领取、提前买入及禁止提前卖出、自动买币加池、价格历史不足/过期、现价偏离参考价、Gas 隔离、恶意路由失败、浅池处理上限。主网实际运行代码的本地测试不等同于主网完整分叉。

另有可重复的运行代码测试：读取链上路由、工厂、WBNB 运行代码，验证代码哈希，放入全新的本地状态，再复制工厂的协议费配置。它使用实际 PancakeSwap 代码，**不是完整分叉**。设置环境变量 `CAI_RUNTIME_NETWORK=testnet` 或 `mainnet`，运行 `node --test tests/contracts.test.mjs` 可分别复现；两套各 20 组已通过。初始的 Uniswap V2 兼容测试仍可直接用 `pnpm test:contracts` 运行。

手机页面自动化在隔离本地链上通过钱包接口执行了部署、加池、启动、参与、开盘与领取，发送的 9 笔交易都留在本地。还验证了错误网络拦截、错误合约拒绝、页面恢复与记录导出，共 8 项检查。真实手机钱包兼容性、公开测试网交易、源码验证及独立安全审查仍待完成。

价格参考至少需要 30 分钟观察，超过 2 小时未更新可能需要重新开始观察。更新观察和处理资金分别有按钮，合约不会自动自行发交易。处理暂缓与挖矿资格是不同状态，页面分别提示。

源码验证所需标准 JSON 可直接从测试页面下载。编译器为 Solidity 0.8.30，优化器 200 次，viaIR，Shanghai。挖矿构造参数依次为三个相同的项目钱包地址与测试路由地址；代币、价格参考由挖矿构造函数创建，具体地址以实际部署回执和链上 getter 为准。
