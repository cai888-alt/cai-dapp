// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {CaiLiquidity} from "./CaiLiquidity.sol";

/// @notice Non-upgradeable daily mining accounting. Calendar days use Beijing midnight.
contract CaiMining is CaiLiquidity {
    uint256 public constant SHARE_PRICE = 0.001 ether;
    uint256 public constant DAY = 1 days;
    uint256 public constant LOCK_DAYS = 30;
    uint256 public constant MAX_LIST_BATCH = 100;
    uint256 public constant MAX_CLAIM_BATCH = 100;
    enum Phase { Prepared, WhitelistMining, PublicMining, Trading }

    uint256 public startAt;
    bool public publicMiningOpen;
    mapping(address => bool) public miningWhitelist;
    mapping(address => address) public referrer;
    mapping(address => uint256) public referrerEffectiveDay;
    mapping(uint256 => mapping(address => bool)) public participated;
    mapping(uint256 => mapping(address => uint256)) public activeChildren;
    mapping(uint256 => mapping(address => bool)) public claimed;
    mapping(uint256 => uint256) public participants;
    mapping(uint256 => uint256) public totalWeight;
    mapping(uint256 => uint256) public claimedForDay;
    uint256 public totalClaimed;
    uint256 public totalParticipations;
    uint256 public uniqueParticipants;
    mapping(address => uint256[]) private accountDays;

    // A referral forest: union by size keeps cycle checks logarithmic, even for deep chains.
    mapping(address => address) private componentParent;
    mapping(address => uint256) private componentSize;
    uint256[] private nonemptyDays;
    uint256[] private cumulativeBudgets;

    error WrongPhase();
    error InvalidStart();
    error InvalidBatch();
    error InvalidReferrer();
    error ReferralCycle();
    error NotMature();
    error NoReward();
    error AlreadyClaimed();
    error UnknownCall();

    event MiningScheduled(uint256 startAt);
    event PhaseChanged(Phase phase);
    event MiningWhitelistSet(address indexed account, bool allowed);
    event ReferrerBound(address indexed account, address indexed referrer, uint256 effectiveDay);
    event Participation(address indexed account, uint256 indexed day, uint256 amount, bool newShare);
    event RewardClaimed(address indexed account, uint256 indexed day, uint256 amount);

    constructor(address manager, address reserveWallet, address lpHolder, address routerAddress)
        CaiLiquidity(manager, reserveWallet, lpHolder, routerAddress) {}

    receive() external payable {
        // Router change from addLiquidity is not a user's second participation.
        if (processing && msg.sender == address(router)) return;
        _receiveParticipation();
    }

    fallback() external payable { revert UnknownCall(); }

    function _receiveParticipation() private nonReentrant {
        _participate(address(0));
    }

    function phase() public view returns (Phase) {
        if (token.tradingOpen()) return Phase.Trading;
        if (!_miningActive()) return Phase.Prepared;
        return publicMiningOpen ? Phase.PublicMining : Phase.WhitelistMining;
    }

    function _miningActive() internal view override returns (bool) {
        return startAt != 0 && block.timestamp >= startAt;
    }

    function scheduleMining(uint256 timestamp) external onlyOwner {
        if (!poolInitialized || startAt != 0 || timestamp <= block.timestamp ||
            (timestamp + 8 hours) % DAY != 0) revert InvalidStart();
        startAt = timestamp;
        emit MiningScheduled(timestamp);
    }

    function openPublicMining() external onlyOwner {
        if (phase() != Phase.WhitelistMining) revert WrongPhase();
        publicMiningOpen = true;
        emit PhaseChanged(Phase.PublicMining);
    }

    function openTrading() external onlyOwner {
        if (phase() != Phase.PublicMining) revert WrongPhase();
        token.openTrading();
        emit PhaseChanged(Phase.Trading);
    }

    function setMiningWhitelist(address[] calldata accounts, bool allowed) external onlyOwner {
        if (accounts.length == 0 || accounts.length > MAX_LIST_BATCH) revert InvalidBatch();
        for (uint256 i; i < accounts.length; ++i) {
            if (accounts[i] == address(0)) revert InvalidConfiguration();
            miningWhitelist[accounts[i]] = allowed;
            emit MiningWhitelistSet(accounts[i], allowed);
        }
    }

    function setEarlyBuyers(address[] calldata accounts, bool allowed) external onlyOwner {
        if (accounts.length == 0 || accounts.length > MAX_LIST_BATCH) revert InvalidBatch();
        for (uint256 i; i < accounts.length; ++i) token.setEarlyBuyer(accounts[i], allowed);
    }

    function currentDay() public view returns (uint256) {
        if (!_miningActive()) revert WrongPhase();
        return (block.timestamp - startAt) / DAY;
    }

    function rewardBudget(uint256 dayIndex) public pure returns (uint256) {
        return (10_000 ether) >> Math.min(dayIndex / 365, 4);
    }

    function unlockAt(uint256 dayIndex) public view returns (uint256) {
        if (startAt == 0) revert WrongPhase();
        return startAt + (dayIndex + 1 + LOCK_DAYS) * DAY;
    }

    function bindReferrer(address sponsor) external nonReentrant { _bind(msg.sender, sponsor); }

    function participate(address sponsor) external payable nonReentrant { _participate(sponsor); }

    function _participate(address sponsor) private {
        Phase p = phase();
        if (p == Phase.Prepared || (p == Phase.WhitelistMining && !miningWhitelist[msg.sender])) revert WrongPhase();
        if (sponsor != address(0)) _bind(msg.sender, sponsor);
        uint256 d = currentDay();
        bool newShare = msg.value >= SHARE_PRICE && !participated[d][msg.sender];
        if (newShare) {
            participated[d][msg.sender] = true;
            if (participants[d] == 0) {
                uint256 previous = cumulativeBudgets.length == 0 ? 0 : cumulativeBudgets[cumulativeBudgets.length - 1];
                nonemptyDays.push(d);
                cumulativeBudgets.push(previous + rewardBudget(d));
            }
            participants[d]++;
            totalParticipations++;
            if (accountDays[msg.sender].length == 0) uniqueParticipants++;
            accountDays[msg.sender].push(d);
            totalWeight[d] += 100 + 10 * activeChildren[d][msg.sender];
            address sponsorAddress = referrer[msg.sender];
            if (sponsorAddress != address(0)) {
                activeChildren[d][sponsorAddress]++;
                if (participated[d][sponsorAddress]) totalWeight[d] += 10;
            }
        }
        emit Participation(msg.sender, d, msg.value, newShare);
        _acceptFunds();
    }

    function _bind(address account, address sponsor) private {
        if (sponsor == address(0) || sponsor == account || referrer[account] != address(0)) revert InvalidReferrer();
        address a = _root(account);
        address b = _root(sponsor);
        if (a == b) revert ReferralCycle();
        uint256 aSize = componentSize[a] == 0 ? 1 : componentSize[a];
        uint256 bSize = componentSize[b] == 0 ? 1 : componentSize[b];
        if (aSize < bSize) {
            componentParent[a] = b;
            componentSize[b] = aSize + bSize;
        } else {
            componentParent[b] = a;
            componentSize[a] = aSize + bSize;
        }
        referrer[account] = sponsor;
        uint256 d = _miningActive() ? currentDay() : 0;
        referrerEffectiveDay[account] = d;
        if (_miningActive() && participated[d][account]) {
            activeChildren[d][sponsor]++;
            if (participated[d][sponsor]) totalWeight[d] += 10;
        }
        emit ReferrerBound(account, sponsor, d);
    }

    function _root(address account) private returns (address root) {
        root = account;
        while (componentParent[root] != address(0)) root = componentParent[root];
        while (componentParent[account] != address(0)) {
            address next = componentParent[account];
            componentParent[account] = root;
            account = next;
        }
    }

    function weightOf(address account, uint256 d) public view returns (uint256) {
        if (!participated[d][account]) return 0;
        uint256 weight = 100 + 5 * activeChildren[d][account];
        address sponsor = referrer[account];
        if (sponsor != address(0) && referrerEffectiveDay[account] <= d && participated[d][sponsor]) weight += 5;
        return weight;
    }

    /// @notice Current-day result is a changing estimate; ended-day result is immutable.
    function rewardOf(address account, uint256 d) public view returns (uint256) {
        uint256 weight = weightOf(account, d);
        return weight == 0 ? 0 : Math.mulDiv(rewardBudget(d), weight, totalWeight[d]);
    }

    function claim(uint256[] calldata daysToClaim) external nonReentrant returns (uint256 amount) {
        if (daysToClaim.length == 0 || daysToClaim.length > MAX_CLAIM_BATCH) revert InvalidBatch();
        for (uint256 i; i < daysToClaim.length; ++i) {
            uint256 d = daysToClaim[i];
            if (block.timestamp < unlockAt(d)) revert NotMature();
            if (claimed[d][msg.sender]) revert AlreadyClaimed();
            uint256 reward = rewardOf(msg.sender, d);
            if (!participated[d][msg.sender]) revert NoReward();
            claimed[d][msg.sender] = true;
            claimedForDay[d] += reward;
            amount += reward;
            emit RewardClaimed(msg.sender, d, reward);
        }
        totalClaimed += amount;
        token.mintReward(msg.sender, amount);
    }

    function participationCount(address account) external view returns (uint256) { return accountDays[account].length; }

    function participationDays(address account, uint256 offset, uint256 limit) external view returns (uint256[] memory result) {
        if (limit > 200) revert InvalidBatch();
        uint256 length = accountDays[account].length;
        if (offset >= length) return new uint256[](0);
        uint256 end = offset + Math.min(limit, length - offset);
        result = new uint256[](end - offset);
        for (uint256 i = offset; i < end; ++i) result[i - offset] = accountDays[account][i];
    }

    /// @notice Exact per-account amounts for a page of participation days; sum pages in the DApp.
    function accountRewards(address account, uint256 offset, uint256 limit) external view returns (
        uint256 estimatedToday, uint256 locked, uint256 unlocked, uint256 alreadyClaimed
    ) {
        if (limit > 200) revert InvalidBatch();
        uint256 length = accountDays[account].length;
        if (offset >= length) return (0, 0, 0, 0);
        uint256 end = offset + Math.min(limit, length - offset);
        uint256 today = currentDay();
        for (uint256 i = offset; i < end; ++i) {
            uint256 d = accountDays[account][i];
            uint256 amount = rewardOf(account, d);
            if (claimed[d][account]) alreadyClaimed += amount;
            else if (d == today) estimatedToday += amount;
            else if (block.timestamp < unlockAt(d)) locked += amount;
            else unlocked += amount;
        }
    }

    /// @notice Budget bounds include unminted rounding dust; never label these exact user entitlements.
    function rewardBudgetBounds() external view returns (uint256 lockedUpperBound, uint256 unlockedUpperBound) {
        if (!_miningActive()) return (0, 0);
        uint256 d = currentDay();
        uint256 ended = _budgetBefore(d);
        uint256 mature = d > LOCK_DAYS ? _budgetBefore(d - LOCK_DAYS) : 0;
        return (ended - mature, mature - totalClaimed);
    }

    function _budgetBefore(uint256 exclusiveDay) private view returns (uint256) {
        uint256 low;
        uint256 high = nonemptyDays.length;
        while (low < high) {
            uint256 mid = (low + high) / 2;
            if (nonemptyDays[mid] < exclusiveDay) low = mid + 1;
            else high = mid;
        }
        return low == 0 ? 0 : cumulativeBudgets[low - 1];
    }
}
