// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IPQVerifier} from "../interfaces/IPQVerifier.sol";

/// @notice ERC-4337 v0.7 packed user operation.
struct PackedUserOperation {
    address sender;
    uint256 nonce;
    bytes initCode;
    bytes callData;
    bytes32 accountGasLimits;
    uint256 preVerificationGas;
    bytes32 gasFees;
    bytes paymasterAndData;
    bytes signature;
}

/// @title OncePQAccount
/// @notice Minimal ERC-4337 v0.7 smart account whose every operation is authorized by ML-DSA-65.
///         `validateUserOp` checks `signature = publicKey (1952 B) ‖ mldsaSignature (3309 B)` over the
///         EntryPoint's userOpHash: the public key must hash to the pinned `pkHash`, and the signature is
///         verified on-chain through the IPQVerifier adapter. No ECDSA key can move this account's funds.
/// @dev Testnet stretch goal (T8). The bundler's EOA still pays gas with ECDSA until QDay Phase 2.
contract OncePQAccount {
    uint256 internal constant PK_LEN = 1952;
    uint256 internal constant SIG_LEN = 3309;
    uint256 internal constant SIG_VALIDATION_FAILED = 1;

    address public immutable entryPoint;
    IPQVerifier public immutable pqVerifier;
    /// @notice keccak256 of the owner's ML-DSA-65 public key.
    bytes32 public immutable pkHash;

    error NotEntryPoint();
    error ZeroAddress();
    error CallFailed(bytes reason);
    error LengthMismatch();

    constructor(address entryPoint_, address pqVerifier_, bytes32 pkHash_) {
        if (entryPoint_ == address(0) || pqVerifier_ == address(0) || pkHash_ == bytes32(0)) revert ZeroAddress();
        entryPoint = entryPoint_;
        pqVerifier = IPQVerifier(pqVerifier_);
        pkHash = pkHash_;
    }

    modifier onlyEntryPoint() {
        if (msg.sender != entryPoint) revert NotEntryPoint();
        _;
    }

    /// @notice Called by the EntryPoint during validation. Returns 0 if the ML-DSA-65 signature is valid, 1 otherwise.
    function validateUserOp(PackedUserOperation calldata userOp, bytes32 userOpHash, uint256 missingAccountFunds)
        external
        onlyEntryPoint
        returns (uint256 validationData)
    {
        bytes calldata s = userOp.signature;
        if (s.length != PK_LEN + SIG_LEN || keccak256(s[:PK_LEN]) != pkHash) {
            validationData = SIG_VALIDATION_FAILED;
        } else {
            validationData =
                pqVerifier.verify(s[:PK_LEN], abi.encodePacked(userOpHash), s[PK_LEN:]) ? 0 : SIG_VALIDATION_FAILED;
        }
        if (missingAccountFunds != 0) {
            (bool ok,) = payable(msg.sender).call{value: missingAccountFunds}("");
            ok; // the EntryPoint verifies the prefund itself
        }
    }

    /// @notice Execute one call. EntryPoint only (i.e. only after ML-DSA validation).
    function execute(address to, uint256 value, bytes calldata data) external onlyEntryPoint {
        _call(to, value, data);
    }

    /// @notice Execute several calls in order. EntryPoint only.
    function executeBatch(address[] calldata to, uint256[] calldata value, bytes[] calldata data) external onlyEntryPoint {
        if (to.length != value.length || to.length != data.length || to.length > 16) revert LengthMismatch();
        for (uint256 i = 0; i < to.length; i++) {
            _call(to[i], value[i], data[i]);
        }
    }

    function _call(address to, uint256 value, bytes calldata data) internal {
        (bool ok, bytes memory ret) = to.call{value: value}(data);
        if (!ok) revert CallFailed(ret);
    }

    receive() external payable {}
}
