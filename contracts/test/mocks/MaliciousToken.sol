// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {MockFiatToken} from "./MockFiatToken.sol";

/// @notice UNIT TESTS ONLY. On every balance update it tries one re-entrant call into `target`.
contract MaliciousToken is MockFiatToken {
    address public target;
    bytes public payload;
    bool public attempted;
    bool public reentrySucceeded;
    bytes public reentryRevertData;

    function arm(address target_, bytes calldata payload_) external {
        target = target_;
        payload = payload_;
        attempted = false;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (target != address(0) && !attempted && from != address(0)) {
            attempted = true;
            (bool ok, bytes memory ret) = target.call(payload);
            reentrySucceeded = ok;
            reentryRevertData = ret;
        }
    }
}
