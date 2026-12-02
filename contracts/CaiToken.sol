// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice No tax. The immutable mining controller alone can mint earned rewards.
contract CaiToken is ERC20 {
    error ControllerOnly();
    error TradingClosed();
    error InvalidConfiguration();

    address public immutable controller;
    address public pair;
    bool public tradingOpen;
    bool public liquidityOperation;
    mapping(address => bool) public earlyBuyer;

    event EarlyBuyerSet(address indexed account, bool allowed);
    event TradingOpened();

    modifier onlyController() {
        if (msg.sender != controller) revert ControllerOnly();
        _;
    }

    constructor(address reserveWallet) ERC20(unicode"財", unicode"財") {
        if (reserveWallet == address(0)) revert InvalidConfiguration();
        controller = msg.sender;
        _mint(reserveWallet, 1_000_000 ether);
        _mint(controller, 1_000_000 ether);
    }

    function configurePair(address value) external onlyController {
        if (pair != address(0) || value == address(0)) revert InvalidConfiguration();
        pair = value;
    }

    function setEarlyBuyer(address account, bool allowed) external onlyController {
        if (account == address(0)) revert InvalidConfiguration();
        earlyBuyer[account] = allowed;
        emit EarlyBuyerSet(account, allowed);
    }

    function setLiquidityOperation(bool active) external onlyController {
        liquidityOperation = active;
    }

    function openTrading() external onlyController {
        if (tradingOpen) revert InvalidConfiguration();
        tradingOpen = true;
        emit TradingOpened();
    }

    function mintReward(address account, uint256 amount) external onlyController {
        _mint(account, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (!tradingOpen && from != address(0) && value != 0) {
            bool internalLiquidity = liquidityOperation &&
                ((from == controller && to == pair) || (from == pair && to == controller));
            bool permittedPurchase = from == pair && earlyBuyer[to];
            if (!internalLiquidity && !permittedPurchase) revert TradingClosed();
        }
        super._update(from, to, value);
    }
}
