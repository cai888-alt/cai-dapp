// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {CaiToken} from "./CaiToken.sol";
import {CaiTwapOracle} from "./CaiTwapOracle.sol";
import {IV2Router, IV2Factory, IV2Pair, IWrappedNative} from "./interfaces/IV2.sol";

abstract contract CaiLiquidity is Ownable2Step, ReentrancyGuard {
    uint256 public constant PROCESS_THRESHOLD = 0.001 ether;
    uint256 public constant MAX_BATCH = 0.01 ether;
    uint256 public constant SLIPPAGE_BPS = 50;
    uint256 public constant MAX_REFERENCE_DEVIATION_BPS = 300;
    uint256 public constant PROCESS_GAS = 650_000;
    uint256 public constant PROCESS_GAS_RESERVE = 120_000;
    address public constant LP_SINK = 0x000000000000000000000000000000000000dEaD;

    CaiToken public immutable token;
    CaiTwapOracle public immutable oracle;
    IV2Router public immutable router;
    IV2Pair public immutable pair;
    address public immutable wrappedNative;
    address public immutable initialLPHolder;
    bool public poolInitialized;
    bool internal processing;
    uint256 public pendingBNB;
    uint256 public liquidityBNB;
    uint256 public totalReceivedBNB;
    uint256 public totalLiquidityBNBSpent;
    uint256 public totalLPLocked;

    error InvalidConfiguration();
    error InitialPoolUnavailable();
    error SelfOnly();
    error ProcessingUnavailable();
    error PriceDeviation();
    error InsufficientProcessingGas();

    event PoolInitialized(uint256 nativeAdded, uint256 tokenAdded, uint256 lp, address indexed holder);
    event ProcessingDeferred(bytes4 reason);
    event LiquidityProcessed(uint256 nativeSpent, uint256 lpLocked, uint256 pending, uint256 pairingBalance);
    event DonationRecognized(uint256 amount);

    constructor(address manager, address reserveWallet, address lpHolder, address routerAddress)
        Ownable(manager)
    {
        if (lpHolder == address(0) || routerAddress.code.length == 0) revert InvalidConfiguration();
        router = IV2Router(routerAddress);
        wrappedNative = router.WETH();
        address factory = router.factory();
        if (wrappedNative.code.length == 0 || factory.code.length == 0) revert InvalidConfiguration();
        initialLPHolder = lpHolder;
        token = new CaiToken(reserveWallet);
        address pairAddress = IV2Factory(factory).getPair(address(token), wrappedNative);
        if (pairAddress == address(0)) pairAddress = IV2Factory(factory).createPair(address(token), wrappedNative);
        pair = IV2Pair(pairAddress);
        token.configurePair(pairAddress);
        oracle = new CaiTwapOracle(pairAddress, wrappedNative);
    }

    /// @notice Initial LP remains with the specified holder for the agreed later manual lock.
    function initializePool() external payable onlyOwner nonReentrant {
        if (poolInitialized || msg.value != 1 ether || pair.totalSupply() != 0) revert InitialPoolUnavailable();
        // Direct mint tolerates unsolicited wrapped-native donations to the empty pair.
        poolInitialized = true;
        token.setLiquidityOperation(true);
        token.transfer(address(pair), 1_000_000 ether);
        IWrappedNative(wrappedNative).deposit{value: msg.value}();
        if (!IWrappedNative(wrappedNative).transfer(address(pair), msg.value)) revert InitialPoolUnavailable();
        uint256 lp = pair.mint(initialLPHolder);
        token.setLiquidityOperation(false);
        oracle.update();
        emit PoolInitialized(msg.value, 1_000_000 ether, lp, initialLPHolder);
    }

    function renounceOwnership() public view override onlyOwner {
        // Accidental renunciation must not strand the project in a closed phase.
        revert InvalidConfiguration();
    }

    function _miningActive() internal view virtual returns (bool);

    function _acceptFunds() internal {
        pendingBNB += msg.value;
        totalReceivedBNB += msg.value;
        _attemptProcessing(false);
    }

    /// @notice Permissionless, no reward/fee to caller. Failed processing preserves balances.
    function processLiquidity() external nonReentrant returns (bool) {
        if (!_miningActive()) revert ProcessingUnavailable();
        if (gasleft() < PROCESS_GAS + PROCESS_GAS_RESERVE) revert InsufficientProcessingGas();
        return _attemptProcessing(true);
    }

    /// @notice Accounts for forced native donations without granting mining eligibility.
    function syncDonations() external nonReentrant {
        uint256 amount = address(this).balance - pendingBNB - liquidityBNB;
        pendingBNB += amount;
        totalReceivedBNB += amount;
        emit DonationRecognized(amount);
    }

    function _attemptProcessing(bool requireFullGas) internal returns (bool success) {
        if (pendingBNB + liquidityBNB < PROCESS_THRESHOLD) return false;
        if (gasleft() < PROCESS_GAS + PROCESS_GAS_RESERVE) {
            emit ProcessingDeferred(InsufficientProcessingGas.selector);
            return false;
        }
        // Keep observations outside the isolated swap, so a warm-up reset survives a failed swap.
        oracle.update();
        // Recheck after the oracle writes: the outer reserve must remain available to finish.
        if (gasleft() < PROCESS_GAS + PROCESS_GAS_RESERVE) {
            if (requireFullGas) revert InsufficientProcessingGas();
            emit ProcessingDeferred(InsufficientProcessingGas.selector);
            return false;
        }
        bytes memory input = abi.encodeCall(this.processIsolated, ());
        bytes4 reason;
        uint256 gasBudget = PROCESS_GAS;
        // Never copy unbounded revert data from the inner call.
        assembly ("memory-safe") {
            success := call(gasBudget, address(), 0, add(input, 32), mload(input), 0, 0)
            if iszero(success) {
                mstore(0, 0)
                let n := returndatasize()
                if gt(n, 4) { n := 4 }
                returndatacopy(0, 0, n)
                reason := mload(0)
            }
        }
        if (!success) emit ProcessingDeferred(reason);
    }

    /// @dev The entire swap/add/LP lock rolls back together. Only the enclosing controller can call.
    function processIsolated() external {
        if (msg.sender != address(this)) revert SelfOnly();
        if (!_miningActive() || !poolInitialized || processing) revert ProcessingUnavailable();
        (uint256 nativeReserve, uint256 tokenReserve) = oracle.reserves();
        uint256 cap = Math.min(MAX_BATCH, nativeReserve / 100);
        cap = Math.min(cap, pendingBNB + liquidityBNB);
        if (cap < PROCESS_THRESHOLD) revert ProcessingUnavailable();
        uint256 referenceQuote = oracle.quote(1 ether);
        uint256 spotQuote = Math.mulDiv(1 ether, tokenReserve, nativeReserve);
        uint256 delta = spotQuote > referenceQuote ? spotQuote - referenceQuote : referenceQuote - spotQuote;
        if (delta > Math.mulDiv(referenceQuote, MAX_REFERENCE_DEVIATION_BPS, 10_000)) revert PriceDeviation();

        processing = true;
        token.setLiquidityOperation(true);
        uint256 lpBefore = pair.balanceOf(LP_SINK);
        uint256 used = _addAvailable(Math.min(cap, liquidityBNB));
        uint256 fresh = Math.min(pendingBNB, cap - used);
        if (fresh >= 2) {
            uint256 toBuy = fresh / 2;
            pendingBNB -= fresh;
            liquidityBNB += fresh - toBuy;
            address[] memory path = new address[](2);
            path[0] = wrappedNative;
            path[1] = address(token);
            uint256[] memory quote = router.getAmountsOut(toBuy, path);
            uint256 minimum = Math.mulDiv(quote[1], 10_000 - SLIPPAGE_BPS, 10_000);
            if (minimum == 0) revert ProcessingUnavailable();
            router.swapExactETHForTokens{value: toBuy}(minimum, path, address(this), block.timestamp);
            used += toBuy;
            used += _addAvailable(Math.min(cap - used, liquidityBNB));
        }
        uint256 locked = pair.balanceOf(LP_SINK) - lpBefore;
        if (locked == 0) revert ProcessingUnavailable();
        token.setLiquidityOperation(false);
        processing = false;
        totalLiquidityBNBSpent += used;
        totalLPLocked += locked;
        emit LiquidityProcessed(used, locked, pendingBNB, liquidityBNB);
    }

    function _addAvailable(uint256 maximumBNB) private returns (uint256 usedBNB) {
        uint256 held = token.balanceOf(address(this));
        if (maximumBNB == 0 || held == 0) return 0;
        (uint256 nativeReserve, uint256 tokenReserve) = oracle.reserves();
        uint256 desiredTokens = Math.min(held, Math.mulDiv(maximumBNB, tokenReserve, nativeReserve));
        // Match Router02's token-first quote exactly. Quoting back and forth with floors
        // can otherwise send zero BNB for a dust-sized add and revert the whole batch.
        uint256 desiredBNB = Math.mulDiv(desiredTokens, nativeReserve, tokenReserve);
        if (desiredBNB == 0 || desiredTokens == 0) return 0;
        uint256 supply = pair.totalSupply();
        // A prior router refund may leave token dust too small to mint even one LP unit.
        // Preserve it to join the next purchase instead of letting it block the entire batch.
        if (Math.mulDiv(desiredTokens, supply, tokenReserve) == 0 ||
            Math.mulDiv(desiredBNB, supply, nativeReserve) == 0) return 0;
        token.approve(address(router), desiredTokens);
        (, usedBNB,) = router.addLiquidityETH{value: desiredBNB}(
            address(token), desiredTokens,
            Math.mulDiv(desiredTokens, 10_000 - SLIPPAGE_BPS, 10_000),
            Math.mulDiv(desiredBNB, 10_000 - SLIPPAGE_BPS, 10_000), LP_SINK, block.timestamp
        );
        token.approve(address(router), 0);
        liquidityBNB -= usedBNB;
    }
}
