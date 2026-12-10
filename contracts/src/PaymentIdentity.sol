// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {IPQVerifier} from "./interfaces/IPQVerifier.sol";

/// @title PaymentIdentity
/// @notice Persistent payment identities. A payout address can only change through Reroute:
///         an ML-DSA-signed request by the recovery key, a freeze, a delay, and the approver's sign-off.
contract PaymentIdentity is EIP712 {
    bytes32 public constant REROUTE_TYPEHASH =
        keccak256("Reroute(bytes32 id,address newPayout,uint64 nonce,uint64 sigDeadline)");

    struct Identity {
        address operator;
        address payout;
        address approver;
        uint64 nonce;
        bool exists;
        bytes32 recoveryPkHash;
    }

    struct PendingReroute {
        address newPayout;
        uint64 readyAt;
        bool approved;
        bool active;
    }

    /// @notice Post-quantum signature verifier.
    IPQVerifier public immutable pqVerifier;
    /// @notice Seconds between a Reroute request and its earliest execution.
    uint64 public immutable delay;

    mapping(bytes32 => Identity) internal _ids;
    mapping(bytes32 => PendingReroute) internal _pending;

    event IdentityRegistered(bytes32 indexed id, address indexed operator, address payout, address approver, bytes32 recoveryPkHash);
    event RerouteRequested(bytes32 indexed id, address newPayout, uint64 readyAt, uint64 nonce);
    event RerouteApproved(bytes32 indexed id, address approver);
    event RerouteExecuted(bytes32 indexed id, address oldPayout, address newPayout, uint64 newNonce);
    event RerouteCancelled(bytes32 indexed id, uint64 newNonce);

    error ZeroAddress();
    error IdentityExists();
    error UnknownIdentity();
    error IdentityFrozen();
    error SignatureExpired();
    error BadPqKey();
    error BadPqSignature();
    error ReroutePending();
    error NoPendingReroute();
    error NotApprover();
    error NotApproved();
    error DelayNotPassed();
    error BadPayout();

    /// @param pqVerifier_ ML-DSA-65 verifier adapter.
    /// @param delay_ Reroute delay in seconds (60 for the demo).
    constructor(address pqVerifier_, uint64 delay_) EIP712("ONCE PaymentIdentity", "1") {
        if (pqVerifier_ == address(0)) revert ZeroAddress();
        pqVerifier = IPQVerifier(pqVerifier_);
        delay = delay_;
    }

    /// @notice Create an identity; the caller becomes its operator.
    /// @param id Identity id (unique).
    /// @param payout Initial payout address.
    /// @param recoveryPkHash keccak256 of the recovery ML-DSA-65 public key.
    /// @param approver Address that approves or cancels Reroutes.
    function register(bytes32 id, address payout, bytes32 recoveryPkHash, address approver) external {
        if (payout == address(0) || approver == address(0) || recoveryPkHash == bytes32(0)) revert ZeroAddress();
        if (_ids[id].exists) revert IdentityExists();
        _ids[id] = Identity({
            operator: msg.sender, payout: payout, approver: approver, nonce: 0, exists: true, recoveryPkHash: recoveryPkHash
        });
        emit IdentityRegistered(id, msg.sender, payout, approver, recoveryPkHash);
    }

    /// @notice EIP-712 digest of a Reroute request (also the ML-DSA message).
    function rerouteDigest(bytes32 id, address newPayout, uint64 nonce, uint64 sigDeadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(REROUTE_TYPEHASH, id, newPayout, nonce, sigDeadline)));
    }

    /// @notice Request a payout change, signed by the recovery key. Freezes payouts until executed or cancelled.
    /// @param id Identity id.
    /// @param newPayout Proposed payout address.
    /// @param sigDeadline Signature expiry (unix seconds).
    /// @param recoveryPk Recovery ML-DSA-65 public key (must hash to the pinned hash).
    /// @param recoverySig ML-DSA-65 signature over `rerouteDigest(id, newPayout, nonce, sigDeadline)`.
    function requestReroute(
        bytes32 id,
        address newPayout,
        uint64 sigDeadline,
        bytes calldata recoveryPk,
        bytes calldata recoverySig
    ) external {
        Identity storage idn = _ids[id];
        if (!idn.exists) revert UnknownIdentity();
        if (_pending[id].active) revert ReroutePending();
        if (newPayout == address(0) || newPayout == idn.payout) revert BadPayout();
        if (sigDeadline < block.timestamp) revert SignatureExpired();
        if (keccak256(recoveryPk) != idn.recoveryPkHash) revert BadPqKey();
        bytes32 digest = rerouteDigest(id, newPayout, idn.nonce, sigDeadline);
        if (!pqVerifier.verify(recoveryPk, abi.encodePacked(digest), recoverySig)) revert BadPqSignature();

        uint64 readyAt = uint64(block.timestamp) + delay;
        _pending[id] = PendingReroute({newPayout: newPayout, readyAt: readyAt, approved: false, active: true});
        emit RerouteRequested(id, newPayout, readyAt, idn.nonce);
    }

    /// @notice Approve the pending Reroute. Approver only.
    /// @param id Identity id.
    function approveReroute(bytes32 id) external {
        PendingReroute storage p = _pendingFor(id);
        if (msg.sender != _ids[id].approver) revert NotApprover();
        p.approved = true;
        emit RerouteApproved(id, msg.sender);
    }

    /// @notice Execute an approved Reroute after the delay. Anyone may call.
    /// @param id Identity id.
    function executeReroute(bytes32 id) external {
        PendingReroute memory p = _pendingFor(id);
        if (!p.approved) revert NotApproved();
        if (block.timestamp < p.readyAt) revert DelayNotPassed();
        Identity storage idn = _ids[id];
        address old = idn.payout;
        idn.payout = p.newPayout;
        idn.nonce += 1;
        delete _pending[id];
        emit RerouteExecuted(id, old, p.newPayout, idn.nonce);
    }

    /// @notice Cancel the pending Reroute and unfreeze. Approver only. Burns the request nonce.
    /// @param id Identity id.
    function cancelReroute(bytes32 id) external {
        _pendingFor(id);
        Identity storage idn = _ids[id];
        if (msg.sender != idn.approver) revert NotApprover();
        idn.nonce += 1;
        delete _pending[id];
        emit RerouteCancelled(id, idn.nonce);
    }

    /// @notice Current payout address. Reverts while a Reroute is pending.
    /// @param id Identity id.
    function payoutOf(bytes32 id) external view returns (address) {
        Identity storage idn = _ids[id];
        if (!idn.exists) revert UnknownIdentity();
        if (_pending[id].active) revert IdentityFrozen();
        return idn.payout;
    }

    /// @notice True while a Reroute is pending.
    function isFrozen(bytes32 id) external view returns (bool) {
        return _pending[id].active;
    }

    /// @notice Identity record (readable even while frozen).
    function identityOf(bytes32 id) external view returns (Identity memory) {
        return _ids[id];
    }

    /// @notice Pending Reroute, if any.
    function pendingRerouteOf(bytes32 id) external view returns (PendingReroute memory) {
        return _pending[id];
    }

    /// @notice EIP-712 domain separator.
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function _pendingFor(bytes32 id) internal view returns (PendingReroute storage p) {
        p = _pending[id];
        if (!p.active) revert NoPendingReroute();
    }
}
