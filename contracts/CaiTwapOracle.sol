// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IV2Pair} from "./interfaces/IV2.sol";

/// @notice Local-test reference parameters; mainnet price protection needs fork review.
/// @dev V2 cumulative prices deliberately wrap at uint256 / uint32 boundaries.
contract CaiTwapOracle {
    uint256 public constant MIN_WINDOW = 30 minutes;
    uint256 public constant MAX_WINDOW = 2 hours;
    uint256 public constant MAX_AGE = 2 hours;
    uint256 private constant Q112 = 2 ** 112;
    IV2Pair public immutable pair;
    bool public immutable nativeIsToken0;
    uint256 public lastObservationAt;
    uint256 public lastCumulative;
    uint256 public averageX112;
    uint256 public averageAt;

    error OracleNotReady();
    event Observation(uint256 timestamp, uint256 average);

    constructor(address pairAddress, address wrappedNative) {
        pair = IV2Pair(pairAddress);
        nativeIsToken0 = pair.token0() == wrappedNative;
    }

    function reserves() public view returns (uint256 nativeReserve, uint256 tokenReserve) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        return nativeIsToken0 ? (r0, r1) : (r1, r0);
    }

    function currentCumulative() public view returns (uint256 cumulative) {
        (uint112 r0, uint112 r1, uint32 lastTime) = pair.getReserves();
        cumulative = nativeIsToken0 ? pair.price0CumulativeLast() : pair.price1CumulativeLast();
        if (r0 == 0 || r1 == 0) return cumulative;
        unchecked {
            uint32 elapsed = uint32(block.timestamp) - lastTime;
            uint256 price = nativeIsToken0 ? (uint256(r1) << 112) / r0 : (uint256(r0) << 112) / r1;
            cumulative += price * elapsed;
        }
    }

    /// @return ready Whether a sufficiently recent, full-window average is available.
    function update() external returns (bool ready) {
        (uint256 nativeReserve, uint256 tokenReserve) = reserves();
        if (nativeReserve == 0 || tokenReserve == 0) return false;
        uint256 cumulative = currentCumulative();
        uint256 elapsed = block.timestamp - lastObservationAt;
        if (lastObservationAt == 0 || elapsed > MAX_WINDOW) {
            lastObservationAt = block.timestamp;
            lastCumulative = cumulative;
            averageX112 = 0;
            averageAt = 0;
            emit Observation(block.timestamp, 0);
            return false;
        }
        if (elapsed >= MIN_WINDOW) {
            uint256 delta;
            unchecked { delta = cumulative - lastCumulative; }
            averageX112 = delta / elapsed;
            averageAt = block.timestamp;
            lastObservationAt = block.timestamp;
            lastCumulative = cumulative;
            emit Observation(block.timestamp, averageX112);
        }
        return averageX112 != 0 && block.timestamp - averageAt <= MAX_AGE;
    }

    function quote(uint256 nativeAmount) external view returns (uint256) {
        if (averageX112 == 0 || block.timestamp - averageAt > MAX_AGE) revert OracleNotReady();
        return Math.mulDiv(nativeAmount, averageX112, Q112);
    }
}
