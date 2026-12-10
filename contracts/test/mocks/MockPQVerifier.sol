// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IPQVerifier} from "../../src/interfaces/IPQVerifier.sol";

/// @notice UNIT TESTS ONLY — never deployed to Aevum. A deterministic stand-in for ML-DSA:
///         a signature is valid iff it equals keccak256("MOCKPQ", publicKey, message).
contract MockPQVerifier is IPQVerifier {
    function verify(bytes calldata publicKey, bytes calldata message, bytes calldata signature)
        external
        pure
        returns (bool)
    {
        return keccak256(signature) == keccak256(abi.encodePacked(sign(publicKey, message)));
    }

    function sign(bytes calldata publicKey, bytes calldata message) public pure returns (bytes32) {
        return keccak256(abi.encodePacked("MOCKPQ", publicKey, message));
    }
}
