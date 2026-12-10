// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @notice UNIT TESTS ONLY. Stands in for the eth-act verifier's raw calling convention
///         (input = pk ‖ sig ‖ msg, output = 32-byte word, 1 = valid) so the adapter can be unit tested.
contract MockRawVerifier {
    enum Mode {
        Expect,
        Revert,
        ShortReturn
    }

    Mode public mode;
    bytes32 public expectedInputHash;

    function setMode(Mode m) external {
        mode = m;
    }

    function expect(bytes calldata input) external {
        expectedInputHash = keccak256(input);
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        if (mode == Mode.Revert) revert("raw verifier revert");
        if (mode == Mode.ShortReturn) return hex"01";
        return abi.encode(keccak256(input) == expectedInputHash ? uint256(1) : uint256(0));
    }
}
