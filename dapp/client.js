import { BrowserProvider, JsonRpcProvider, FetchRequest, Contract, Interface, getAddress, ZeroAddress, parseEther, keccak256 } from './vendor/ethers.min.js';
import { requireTestnet, requireMatchingRuntime } from '../safety.js';
import { findParticipationBlock } from './incense.js';

const pairABI = ['function balanceOf(address) view returns(uint256)', 'function getReserves() view returns(uint112,uint112,uint32)', 'function token0() view returns(address)'];
export const SHARE = parseEther('0.001');
export const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();
export async function parallelMap(values, mapper, concurrency = 6) {
  const result = new Array(values.length); let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    while (cursor < values.length) { const index = cursor++; result[index] = await mapper(values[index], index); }
  }));
  return result;
}

export class CaiClient {
  constructor(bundle, deployment) {
    if (bundle.network.chainId !== 97 || deployment.chainId !== 97) throw new Error('本页面只支持 BSC 测试网。');
    this.bundle = bundle; this.deployment = deployment; this.version = 0; this.account = null; this.wallet = null;
    this.fast = bundle.profile?.kind === 'accelerated-testnet';
    this.period = this.fast ? 60n : 86400n;
    this.lockPeriods = 30n;
    this.providers = deployment.rpcUrls.map(url => {
      const request = new FetchRequest(url); request.timeout = 12000;
      return new JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
    });
    this.providerIndex = 0;
    this.iface = new Interface(bundle.contracts.CaiMining.abi);
    this.incenseCache = new Map();
  }
  contracts(provider) {
    return {
      mining: new Contract(this.deployment.mining, this.bundle.contracts.CaiMining.abi, provider),
      token: new Contract(this.deployment.token, this.bundle.contracts.CaiToken.abi, provider),
      oracle: new Contract(this.deployment.oracle, this.bundle.contracts.CaiTwapOracle.abi, provider),
      pair: new Contract(this.deployment.pair, pairABI, provider),
    };
  }
  async verify(provider) {
    if (BigInt(await provider.send('eth_chainId', [])) !== 97n) throw new Error('读取节点不是 BSC 测试网。');
    await parallelMap(['CaiMining', 'CaiToken', 'CaiTwapOracle'], async name => {
      const key = { CaiMining: 'mining', CaiToken: 'token', CaiTwapOracle: 'oracle' }[name];
      requireMatchingRuntime(await provider.getCode(this.deployment[key]), this.bundle.contracts[name]);
    });
    for (const dependency of this.bundle.dependencies) if (keccak256(await provider.getCode(dependency.address)) !== dependency.codeHash) throw new Error('PancakeSwap 代码核验失败。');
    const { mining, token, oracle } = this.contracts(provider);
    const [period, lock] = await Promise.all([mining.DAY(), mining.LOCK_DAYS()]);
    if (period !== this.period || lock !== this.lockPeriods || this.fast && !await mining.FAST_TEST()) throw new Error('链上时间规则与当前页面不符，已停止操作。');
    const values = await Promise.all([mining.token(), mining.pair(), mining.oracle(), mining.router(), mining.wrappedNative(), token.controller(), token.pair(), oracle.pair()]);
    const expected = [this.deployment.token, this.deployment.pair, this.deployment.oracle, this.bundle.network.router, this.bundle.network.wrappedNative, this.deployment.mining, this.deployment.pair, this.deployment.pair];
    if (values.some((value, i) => !same(value, expected[i]))) throw new Error('合约关联地址与已核验部署不符。');
  }
  async withReader(fn) {
    let error;
    for (let i = 0; i < this.providers.length; i++) {
      const index = (this.providerIndex + i) % this.providers.length;
      try { const result = await fn(this.providers[index]); this.providerIndex = index; return result; }
      catch (e) { error = e; }
    }
    throw error;
  }
  incenseKey(account) { return `cai:incense:block:97:${this.deployment.mining.toLowerCase()}:${account.toLowerCase()}`; }
  rememberIncense(account, day, block) {
    const entry = { day: day.toString(), number: block.number, hash: block.hash, timestamp: block.timestamp };
    this.incenseCache.set(account.toLowerCase(), entry);
    try { localStorage.setItem(this.incenseKey(account), JSON.stringify({ day: entry.day, number: entry.number })); } catch { /* Only a search hint; never trusted as proof. */ }
  }
  async incenseAt(provider, account, day, result) {
    const version = this.version;
    if (day === undefined || Number(result.start + (day + 1n) * result.period) + 86400 <= result.timestamp) return 0;
    const cache = this.incenseCache.get(account.toLowerCase());
    let block;
    if (cache?.day === day.toString() && cache.number <= result.block) {
      const current = await provider.getBlock(cache.number);
      if (current?.hash === cache.hash) block = current;
      else this.incenseCache.delete(account.toLowerCase());
    }
    if (!block) {
      let saved;
      try { saved = JSON.parse(localStorage.getItem(this.incenseKey(account)) || '{}'); } catch { saved = {}; }
      const data = this.iface.encodeFunctionData('participated', [day, account]);
      const participatedAt = async number => {
        if (version !== this.version) throw new Error('Wallet session changed');
        const response = await provider.send('eth_call', [{ to: this.deployment.mining, data }, `0x${number.toString(16)}`]);
        // A block before contract creation has no code and returns empty bytes.
        return response === '0x' ? false : this.iface.decodeFunctionResult('participated', response)[0];
      };
      const bound = this.deployment.deploymentBlock;
      block = await findParticipationBlock({ latestBlock: result.block, lowerBound: Number.isSafeInteger(bound) && bound <= result.block ? bound : 0, hint: saved?.day === day.toString() ? saved.number : undefined, participatedAt, blockAt: number => provider.getBlock(number) });
      const start = Number(result.start + day * result.period);
      if (!block || block.timestamp < start || block.timestamp >= start + Number(result.period)) throw new Error('Participation timestamp mismatch');
      this.rememberIncense(account, day, block);
    }
    return block.timestamp;
  }
  async load(page = 0, onAccount = () => {}) {
    const version = this.version, account = this.account;
    const snapshot = await this.withReader(async provider => {
      if (!this.verifiedProviders?.has(provider)) {
        await this.verify(provider); this.verifiedProviders ??= new Set(); this.verifiedProviders.add(provider);
      }
      const block = await provider.getBlock('latest'); if (!block) throw new Error('无法读取最新区块。');
      const at = { blockTag: block.number }, { mining, token, pair } = this.contracts(provider);
      const [start, phase, initialized, supply, pending, pairing, claimed, unique, participations, received, lpLocked, lpHolder, bounds, reserves, token0] = await Promise.all([
        mining.startAt(at), mining.phase(at), mining.poolInitialized(at), token.totalSupply(at), mining.pendingBNB(at), mining.liquidityBNB(at), mining.totalClaimed(at), mining.uniqueParticipants(at), mining.totalParticipations(at), mining.totalReceivedBNB(at), mining.totalLPLocked(at), mining.initialLPHolder(at), mining.rewardBudgetBounds(at), pair.getReserves(at), pair.token0(at),
      ]);
      const period = this.period;
      const day = start > 0n && BigInt(block.timestamp) >= start ? (BigInt(block.timestamp) - start) / period : null;
      const [participants, totalWeight, budget, holderLP] = await Promise.all([
        day === null ? 0n : mining.participants(day, at), day === null ? 0n : mining.totalWeight(day, at), mining.rewardBudget(day ?? 0n, at), pair.balanceOf(lpHolder, at),
      ]);
      const result = { version, account, period, block: block.number, timestamp: block.timestamp, loadedAt: Date.now(), start, phase: Number(phase), initialized, day, supply, pending, pairing, claimed, unique, participations, received, lpLocked, holderLP, bounds, participants, totalWeight, budget, nativeReserve: reserves[same(token0, this.deployment.token) ? 1 : 0], tokenReserve: reserves[same(token0, this.deployment.token) ? 0 : 1] };
      if (!account) return result;
      const [count, referrer, whitelisted, balance, tokenBalance, participated, userWeight, children] = await Promise.all([
        mining.participationCount(account, at), mining.referrer(account, at), mining.miningWhitelist(account, at), provider.getBalance(account, block.number), token.balanceOf(account, at), day === null ? false : mining.participated(day, account, at), day === null ? 0n : mining.weightOf(account, day, at), day === null ? 0n : mining.activeChildren(day, account, at),
      ]);
      const pages = Array.from({ length: Math.ceil(Number(count) / 200) }, (_, i) => i * 200);
      const summaries = await parallelMap(pages, offset => mining.accountRewards(account, offset, 200, at));
      const sums = [0n, 0n, 0n, 0n]; for (const summary of summaries) summary.forEach((value, i) => sums[i] += value);
      const pageCount = Math.max(1, Math.ceil(Number(count) / 20));
      const currentPage = Math.min(Math.max(0, page), pageCount - 1);
      const end = Math.max(0, Number(count) - currentPage * 20), offset = Math.max(0, end - 20);
      const days = Array.from(await mining.participationDays(account, offset, end - offset, at)).reverse();
      const rows = await parallelMap(days, async d => {
        const [reward, claimed] = await Promise.all([mining.rewardOf(account, d, at), mining.claimed(d, account, at)]);
        return { day: d, reward, claimed, unlock: Number(start + (d + 31n) * period) };
      });
      // At most 30 ended participation days can still be locked. Include today too.
      const recent = await mining.participationDays(account, Math.max(0, Number(count) - 31), 31, at);
      const nextUnlock = recent.map(d => Number(start + (d + 31n) * period)).filter(t => t > block.timestamp && t < Number(start + ((day ?? 0n) + 31n) * period)).sort((a, b) => a - b)[0] ?? null;
      const user = { count, referrer, whitelisted, balance, tokenBalance, participated, weight: userWeight, children: participated ? children : 0n, sums, rows, nextUnlock, page: currentPage, pageCount };
      // Publish already-verified rewards/eligibility before a cold historical search.
      // A missing timestamp is explicitly unknown, never treated as a new ignition.
      if (version === this.version && same(account, this.account)) onAccount({ ...result, user: { ...user, litAt: 0, incenseKnown: false } });
      let litAt = 0, incenseKnown = true;
      try { litAt = await this.incenseAt(provider, account, recent.at(-1), result); }
      catch { incenseKnown = false; } // Timing lookup must not hide rewards or invent a fresh burn window.
      return { ...result, user: { ...user, litAt, incenseKnown } };
    });
    if (this.version !== version || !same(account, this.account) && account !== this.account) throw new Error('账户已变化，已丢弃旧账户数据。');
    return snapshot;
  }
  clearWallet() {
    this.version++;
    // Keep a submitted transaction's provider alive until its receipt is handled.
    // Account changes still invalidate every subsequent signing request.
    if (this.walletProvider && !this.activeProviders?.has(this.walletProvider)) this.walletProvider.destroy();
    this.walletProvider = null; this.wallet = null; this.account = null; this.chainId = null;
  }
  async connect(injected) {
    this.clearWallet();
    const version = this.version;
    const accounts = await injected.request({ method: 'eth_requestAccounts' });
    if (!accounts?.length) throw new Error('钱包未提供账户。');
    const chainId = Number(await injected.request({ method: 'eth_chainId' }));
    if (version !== this.version) throw new Error('连接状态已变化，请重试。');
    this.wallet = injected; this.account = getAddress(accounts[0]); this.chainId = chainId;
    this.walletProvider = new BrowserProvider(injected, undefined, { cacheTimeout: -1 });
  }
  async session(version = this.version, account = this.account) {
    if (!this.wallet || !account || !this.walletProvider) throw new Error('请先连接手机钱包。');
    await requireTestnet(this.wallet);
    const accounts = await this.wallet.request({ method: 'eth_accounts' });
    if (version !== this.version || !same(accounts[0], account)) throw new Error('钱包账户已变化，请重新连接。');
    return this.walletProvider.getSigner(account);
  }
  async claimBatch(progress = () => {}) {
    const account = this.account, version = this.version;
    await this.session(version, account);
    return this.withReader(async provider => {
      const { mining } = this.contracts(provider), block = await provider.getBlock('latest'), at = { blockTag: block.number };
      const count = Number(await mining.participationCount(account, at)), result = [];
      for (let offset = 0; offset < count && result.length < 100; offset += 100) {
        if (version !== this.version) throw new Error('钱包账户已变化。');
        const days = Array.from(await mining.participationDays(account, offset, 100, at));
        const states = await parallelMap(days, async day => ({ day, mature: Number(await mining.unlockAt(day, at)) <= block.timestamp, claimed: await mining.claimed(day, account, at) }));
        result.push(...states.filter(row => row.mature && !row.claimed).map(row => row.day));
        progress(Math.min(count, offset + 100), count);
      }
      return result.slice(0, 100);
    });
  }
  async send(method, args = [], onStage = () => {}) {
    const provider = this.walletProvider;
    this.activeProviders ??= new Set();
    if (provider) this.activeProviders.add(provider);
    try { return await this.sendChecked(method, args, onStage); }
    finally {
      if (provider) { this.activeProviders.delete(provider); if (provider !== this.walletProvider) provider.destroy(); }
    }
  }
  async sendChecked(method, args, onStage) {
    const account = this.account, version = this.version;
    const signer = await this.session(version, account), provider = this.walletProvider;
    await this.verify(provider);
    const { mining, oracle } = this.contracts(provider);
    let value = 0n;
    if (method === 'participate') {
      const phase = Number(await mining.phase());
      if (phase === 0) throw new Error('挖矿尚未启动，请等到链上启动时间。');
      if (phase === 1 && !await mining.miningWhitelist(account)) throw new Error('当前为白名单挖矿阶段，你的地址尚未获得资格。');
      if (await mining.participated(await mining.currentDay(), account)) throw new Error('你今天已有一份资格，无需再次付款。');
      const bound = await mining.referrer(account);
      if (bound !== ZeroAddress && args[0] !== ZeroAddress) throw new Error('你已绑定推荐人，请刷新后重试。');
      value = SHARE;
    } else if (method === 'bindReferrer') {
      if (await mining.referrer(account) !== ZeroAddress) throw new Error('推荐人已绑定，不能修改。');
    } else if (!['claim', 'processLiquidity', 'update'].includes(method)) throw new Error('不支持的测试网操作。');
    const contract = method === 'update' ? oracle : mining;
    const tx = { ...await contract[method].populateTransaction(...args, { value }), chainId: 97, type: 0 };
    onStage({ state: 'estimating' });
    let estimate;
    try { estimate = await signer.estimateGas(tx); }
    catch (error) {
      const data = error.data ?? error.info?.error?.data?.data ?? error.info?.error?.data;
      try { if (typeof data === 'string') error.caiReason = this.iface.parseError(data)?.name; } catch {}
      throw error;
    }
    tx.gasLimit = estimate * 125n / 100n;
    const floor = method === 'participate' ? 1500000n : method === 'processLiquidity' ? 1100000n : 0n;
    if (tx.gasLimit < floor) tx.gasLimit = floor;
    tx.gasPrice = BigInt(await provider.send('eth_gasPrice', []));
    if (await provider.getBalance(account) < value + tx.gasLimit * tx.gasPrice) throw new Error('tBNB 测试币不足，请预留参与金额和 Gas。');
    onStage({ state: 'signing', gasLimit: tx.gasLimit, gasPrice: tx.gasPrice, value });
    await this.session(version, account);
    const response = await signer.sendTransaction(tx);
    onStage({ state: 'submitted', hash: response.hash, account, method });
    let receipt;
    try { receipt = await response.wait(2); }
    catch (error) {
      if (error.code === 'TRANSACTION_REPLACED' && !error.cancelled && error.receipt?.status === 1) receipt = error.receipt;
      else throw error;
    }
    if (receipt?.status !== 1) throw new Error('链上交易未成功。');
    const events = receipt.logs.filter(log => same(log.address, this.deployment.mining)).map(log => { try { return this.iface.parseLog(log); } catch { return null; } }).filter(Boolean);
    const participation = events.find(event => event.name === 'Participation' && event.args.newShare && same(event.args.account, account));
    if (participation) {
      try {
        const block = await provider.getBlock(receipt.blockNumber);
        if (block?.hash === receipt.blockHash) this.rememberIncense(account, participation.args.day, block);
      } catch { /* A confirmed transaction remains successful if this optional lookup fails. */ }
    }
    return { receipt, events, account, version, sameSession: version === this.version && same(account, this.account) };
  }
  async receipt(hash) { return this.withReader(provider => provider.getTransactionReceipt(hash)); }
}

export function errorMessage(error) {
  if (error.code === 4001 || error.code === 'ACTION_REJECTED') return '你取消了钱包确认，未完成本次操作。';
  if (error.code === 'TRANSACTION_REPLACED' && error.cancelled) return '交易已被取消或替换，请查看钱包交易记录。';
  const names = { ReferralCycle: '该推荐关系会形成循环，不能绑定。', InvalidReferrer: '推荐人无效、已绑定，或地址是自己。', NotMature: '奖励尚未到解锁时间。', AlreadyClaimed: '这份奖励已经领取，请刷新记录。', WrongPhase: '当前阶段不允许该操作。', NoReward: '该日没有可领取的奖励。' };
  return names[error.caiReason] || error.reason || error.shortMessage || error.message || '读取或交易失败，请重试。';
}
