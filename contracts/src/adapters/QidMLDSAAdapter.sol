// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IPQVerifier} from "../interfaces/IPQVerifier.sol";

/// @notice Interface of the MIT-licensed `MLDSAKeyStore` (github.com/MendeMatthias/qid-aevum-agent-limits, src/MLDSAKeyStore.sol),
///         reported on Aevum at 0x44f5597c0a0aa0d9a7636be97039948d03f76065. Signatures copied from that source.
interface IMLDSAKeyStore {
    function registerKey(bytes calldata pk) external returns (bytes32 keyId);
    function expandRow(bytes32 keyId, uint256 r) external;
    function keyInfo(bytes32 keyId) external view returns (uint8 set, uint8 rowsDone, uint256 rowCount, bool ready, address pkBlob);
    function verify(bytes32 keyId, bytes calldata message, bytes calldata signature) external view returns (bool);
}

/// @title QidMLDSAAdapter
/// @notice Fallback ML-DSA-65 verifier behind ONCE's IPQVerifier: the key store's pure FIPS 204 verify (empty context).
/// @dev The key store verifies by keyId = keccak256(publicKey), and only after the key is registered and all 6 rows are
///      expanded (one-time, permissionless: `prepareKey` + `expandRow`). An unexpanded or unknown key, a wrong length or any
///      revert returns false, so a failure never counts as valid. Swap-in only: ONCE's deployed contracts use the eth-act adapter.
contract QidMLDSAAdapter is IPQVerifier {
    uint256 internal constant PK_LEN = 1952;
    uint256 internal constant SIG_LEN = 3309;
    uint256 public constant ROWS = 6; // k for ML-DSA-65

    IMLDSAKeyStore public immutable store;

    error ZeroAddress();

    constructor(address store_) {
        if (store_ == address(0)) revert ZeroAddress();
        store = IMLDSAKeyStore(store_);
    }

    /// @notice One-time: register a pinned key with the store. Then call `store.expandRow(keyId, r)` for r = 0..5.
    function prepareKey(bytes calldata publicKey) external returns (bytes32 keyId) {
        keyId = store.registerKey(publicKey);
    }

    function keyReady(bytes calldata publicKey) external view returns (bool ready) {
        (,,, ready,) = store.keyInfo(keccak256(publicKey));
    }

    /// @inheritdoc IPQVerifier
    function verify(bytes calldata publicKey, bytes calldata message, bytes calldata signature) external view returns (bool) {
        if (publicKey.length != PK_LEN || signature.length != SIG_LEN) return false;
        try store.verify(keccak256(publicKey), message, signature) returns (bool ok) {
            return ok;
        } catch {
            return false;
        }
    }
}
