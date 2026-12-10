// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IPQVerifier} from "../interfaces/IPQVerifier.sol";

/// @title EthActMLDSA65Adapter
/// @notice Adapter for the eth-act `ml-dsa-fv` ML-DSA-65 verifier deployed on QDay Aevum
///         (0x3066c6fff86d50FcEC743A6CD9f363e710919919, verified in docs/VERIFICATION.md P3).
/// @dev The verifier is called as `staticcall(abi.encodePacked(pk, sig, message))` and returns a
///      32-byte word, 1 = valid. Any failure (bad lengths, revert, short return) returns false.
contract EthActMLDSA65Adapter is IPQVerifier {
    uint256 internal constant PK_LEN = 1952;
    uint256 internal constant SIG_LEN = 3309;

    /// @notice The underlying verifier contract.
    address public immutable verifier;

    error ZeroAddress();

    /// @param verifier_ Address of the eth-act ML-DSA-65 verifier.
    constructor(address verifier_) {
        if (verifier_ == address(0)) revert ZeroAddress();
        verifier = verifier_;
    }

    /// @inheritdoc IPQVerifier
    function verify(bytes calldata publicKey, bytes calldata message, bytes calldata signature)
        external
        view
        returns (bool)
    {
        if (publicKey.length != PK_LEN || signature.length != SIG_LEN) return false;
        (bool ok, bytes memory ret) = verifier.staticcall(abi.encodePacked(publicKey, signature, message));
        if (!ok || ret.length != 32) return false;
        return abi.decode(ret, (uint256)) == 1;
    }
}
