// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IV2Router} from "../interfaces/IV2.sol";

/// @dev Test-only router wrapper. Never use in a deployment configuration.
contract AdversarialRouter {
    IV2Router public immutable realRouter;
    uint256 public mode;
    constructor(address actual) { realRouter = IV2Router(actual); }
    function setMode(uint256 value) external { mode = value; }
    function WETH() external view returns (address) { return realRouter.WETH(); }
    function factory() external view returns (address) { return realRouter.factory(); }
    function getAmountsOut(uint256 amount, address[] calldata path) external view returns (uint256[] memory) {
        return realRouter.getAmountsOut(amount, path);
    }
    function swapExactETHForTokens(uint256 minimum, address[] calldata path, address to, uint256 deadline)
        external payable returns (uint256[] memory)
    {
        return realRouter.swapExactETHForTokens{value: msg.value}(minimum, path, to, deadline);
    }
    function addLiquidityETH(address token, uint256 desired, uint256 minToken, uint256 minBNB, address to, uint256 deadline)
        external payable returns (uint256, uint256, uint256)
    {
        if (mode == 1) revert("forced add failure after swap");
        if (mode == 2) { assembly { revert(0, 1048576) } }
        if (mode == 3) { while (gasleft() > 100) {} revert(); }
        if (mode == 4) {
            (bool reentered,) = msg.sender.call{value: 1}(abi.encodeWithSignature("participate(address)", address(0)));
            require(!reentered, "reentry unexpectedly succeeded");
        }
        (bool ok, bytes memory data) = address(realRouter).delegatecall(abi.encodeCall(
            IV2Router.addLiquidityETH, (token, desired, minToken, minBNB, to, deadline)
        ));
        require(ok, "delegate add failed");
        return abi.decode(data, (uint256, uint256, uint256));
    }
    receive() external payable {}
}
