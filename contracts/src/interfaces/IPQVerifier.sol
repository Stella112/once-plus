// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title IPQVerifier
/// @notice Post-quantum (ML-DSA-65) signature verifier used by every ONCE contract.
interface IPQVerifier {
    /// @notice Verify an ML-DSA-65 signature.
    /// @param publicKey 1952-byte ML-DSA-65 public key.
    /// @param message Signed message (ONCE always signs a 32-byte EIP-712 digest).
    /// @param signature 3309-byte ML-DSA-65 signature (FIPS 204 pure mode, empty context).
    /// @return valid True iff the signature is valid.
    function verify(bytes calldata publicKey, bytes calldata message, bytes calldata signature)
        external
        view
        returns (bool valid);
}
