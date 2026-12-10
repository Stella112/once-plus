// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {IERC3009, IPaymentIdentity} from "./interfaces/IOnce.sol";
import {IPQVerifier} from "./interfaces/IPQVerifier.sol";

/// @title OnceMilestones
/// @notice Recipe 5, milestone payments. The payer escrows the full price with one relayable EIP-3009 authorization.
///         The obligation lists up to 10 milestones, each with an amount and a verifier (pinned ML-DSA-65 key hash).
///         When a verifier signs that its milestone is complete (ML-DSA-65 over the EIP-712 digest of
///         Milestone(id, index, version, sigDeadline), checked on-chain), that tranche goes to the payee's PaymentIdentity
///         payout through the Waterfall (fee reserve, then payee). After the final deadline, whatever is still unreleased
///         returns to the payer.
contract OnceMilestones is ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    bytes32 public constant NONCE_DOMAIN = keccak256("ONCE_MILESTONES_V1");
    bytes32 public constant MILESTONE_TYPEHASH = keccak256("Milestone(bytes32 id,uint256 index,uint32 version,uint64 sigDeadline)");
    uint256 public constant MAX_MILESTONES = 10;
    uint256 public constant MAX_FEE_BPS = 1_000;
    uint32 public constant VERSION = 1;

    struct Milestone {
        uint256 amount;
        bytes32 verifierPkHash;
        bool released;
    }

    struct Obligation {
        address payer;
        bytes32 payeeIdentity;
        uint256 total;
        uint256 released;
        uint64 finalDeadline;
        bool closed;
    }

    struct Auth {
        uint256 validAfter;
        uint256 validBefore;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    IERC20 public immutable token;
    IPaymentIdentity public immutable identity;
    IPQVerifier public immutable pqVerifier;
    address public immutable feeReserve;
    uint256 public immutable feeBps;
    mapping(bytes32 => Obligation) internal obligations;
    mapping(bytes32 => Milestone[]) internal milestones;

    event MilestonesOpened(bytes32 indexed id, address indexed payer, bytes32 indexed payeeIdentity, uint256 total, uint256 count, uint64 finalDeadline);
    event MilestoneReleased(bytes32 indexed id, uint256 index, uint256 amount);
    event Distribution(bytes32 indexed id, uint256 index, address indexed recipient, uint256 amount, uint8 kind); // kind 1 FeeReserve, 2 Payee
    event Refunded(bytes32 indexed id, address indexed payer, uint256 amount);

    error ZeroAddress();
    error BadParams();
    error Exists();
    error NoObligation();
    error Closed();
    error AlreadyReleased();
    error SignatureExpired();
    error PqKeyMismatch();
    error BadPqSignature();
    error TooEarly();
    error IdentityFrozen();
    error PaymentNotReceived();

    constructor(address token_, address identity_, address pqVerifier_, address feeReserve_, uint256 feeBps_) EIP712("ONCE", "1") {
        if (token_ == address(0) || identity_ == address(0) || pqVerifier_ == address(0) || feeReserve_ == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert BadParams();
        token = IERC20(token_);
        identity = IPaymentIdentity(identity_);
        pqVerifier = IPQVerifier(pqVerifier_);
        feeReserve = feeReserve_;
        feeBps = feeBps_;
    }

    /// @notice The EIP-3009 nonce the payer signs: binds chain, contract, id, payer, payee, total and the milestone list.
    function authorizationNonce(bytes32 id, address payer, bytes32 payeeIdentity, uint256[] calldata amounts, bytes32[] calldata verifierPkHashes, uint64 finalDeadline)
        public
        view
        returns (bytes32)
    {
        return keccak256(abi.encode(NONCE_DOMAIN, block.chainid, address(this), id, payer, payeeIdentity, keccak256(abi.encode(amounts, verifierPkHashes)), finalDeadline));
    }

    /// @notice Open: escrows the sum of the milestone amounts from the payer (one signature; anyone may relay).
    function open(
        bytes32 id,
        address payer,
        bytes32 payeeIdentity,
        uint256[] calldata amounts,
        bytes32[] calldata verifierPkHashes,
        uint64 finalDeadline,
        Auth calldata a
    ) external nonReentrant {
        uint256 n = amounts.length;
        if (payer == address(0) || n == 0 || n > MAX_MILESTONES || n != verifierPkHashes.length || finalDeadline <= block.timestamp) revert BadParams();
        if (obligations[id].payer != address(0)) revert Exists();
        identity.payoutOf(payeeIdentity); // reverts for an unknown or frozen payee
        uint256 total;
        for (uint256 i = 0; i < n; i++) {
            if (amounts[i] == 0 || verifierPkHashes[i] == bytes32(0)) revert BadParams();
            total += amounts[i];
            milestones[id].push(Milestone(amounts[i], verifierPkHashes[i], false));
        }
        obligations[id] = Obligation(payer, payeeIdentity, total, 0, finalDeadline, false);
        emit MilestonesOpened(id, payer, payeeIdentity, total, n, finalDeadline);
        bytes32 nonce = authorizationNonce(id, payer, payeeIdentity, amounts, verifierPkHashes, finalDeadline);
        uint256 before = token.balanceOf(address(this));
        IERC3009(address(token)).receiveWithAuthorization(payer, address(this), total, a.validAfter, a.validBefore, nonce, a.v, a.r, a.s);
        if (token.balanceOf(address(this)) != before + total) revert PaymentNotReceived();
    }

    /// @notice EIP-712 digest a milestone's verifier signs with ML-DSA-65.
    function milestoneDigest(bytes32 id, uint256 index, uint64 sigDeadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(MILESTONE_TYPEHASH, id, index, VERSION, sigDeadline)));
    }

    /// @notice Release one milestone with its verifier's ML-DSA-65 signature (checked on-chain). Anyone may submit it.
    function release(bytes32 id, uint256 index, uint64 sigDeadline, bytes calldata verifierPk, bytes calldata verifierSig) external nonReentrant {
        Obligation storage o = obligations[id];
        if (o.payer == address(0)) revert NoObligation();
        if (o.closed || block.timestamp > o.finalDeadline) revert Closed();
        if (index >= milestones[id].length) revert BadParams();
        Milestone storage m = milestones[id][index];
        if (m.released) revert AlreadyReleased();
        if (block.timestamp > sigDeadline) revert SignatureExpired();
        if (keccak256(verifierPk) != m.verifierPkHash) revert PqKeyMismatch();
        if (!pqVerifier.verify(verifierPk, abi.encodePacked(milestoneDigest(id, index, sigDeadline)), verifierSig)) revert BadPqSignature();
        if (identity.isFrozen(o.payeeIdentity)) revert IdentityFrozen();
        address payee = identity.payoutOf(o.payeeIdentity);
        uint256 fee = m.amount * feeBps / 10_000;
        m.released = true;
        o.released += m.amount;
        if (o.released == o.total) o.closed = true;
        emit MilestoneReleased(id, index, m.amount);
        emit Distribution(id, index * 2, feeReserve, fee, 1);
        emit Distribution(id, index * 2 + 1, payee, m.amount - fee, 2);
        if (fee != 0) token.safeTransfer(feeReserve, fee);
        token.safeTransfer(payee, m.amount - fee);
    }

    /// @notice Anyone, after the final deadline: return every unreleased tranche to the payer.
    function refundRemaining(bytes32 id) external nonReentrant {
        Obligation storage o = obligations[id];
        if (o.payer == address(0)) revert NoObligation();
        if (o.closed) revert Closed();
        if (block.timestamp <= o.finalDeadline) revert TooEarly();
        uint256 rest = o.total - o.released;
        o.closed = true;
        o.released = o.total;
        emit Refunded(id, o.payer, rest);
        if (rest != 0) token.safeTransfer(o.payer, rest);
    }

    function obligationOf(bytes32 id) external view returns (Obligation memory) { return obligations[id]; }
    function milestonesOf(bytes32 id) external view returns (Milestone[] memory) { return milestones[id]; }
}
