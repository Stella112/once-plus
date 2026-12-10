// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {IERC3009, IPaymentIdentity} from "./interfaces/IOnce.sol";
import {IPQVerifier} from "./interfaces/IPQVerifier.sol";

/// @title OnceMetered
/// @notice Recipe 3, time-metered escrow. The payer escrows `amount` with one EIP-3009 authorization (relayable; the payer
///         needs no gas). On stop or at the end, the seller is paid for the time actually used (minus the fee) at its
///         PaymentIdentity payout, and the payer gets the unused part back. Σ out == amount. Reuses PaymentIdentity,
///         the fee reserve and settlement's nonce binding. The core contracts are untouched.
///         Verified-tick mode (same contract): the payer escrows ticks × tickAmount with one authorization; a verifier pinned at
///         open ML-DSA-signs each accepted tick (EIP-712 `Tick`), and only signed ticks are released, strictly in order. A signed
///         `TickFail` halts the session; after a halt, or when the next tick misses its deadline, anyone returns the rest to
///         the payer. A failed tick is never paid; the verifier is the trust assumption.
contract OnceMetered is ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    bytes32 public constant NONCE_DOMAIN = keccak256("ONCE_METERED_V1");
    uint256 public constant MAX_FEE_BPS = 1_000;

    struct Session {
        address payer;
        bytes32 sellerIdentity;
        uint64 startTime;
        uint64 duration;
        uint256 amount;
        bool closed;
    }

    /// @notice The payer's EIP-3009 receiveWithAuthorization signature (to = this contract).
    struct Auth {
        uint256 validAfter;
        uint256 validBefore;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    struct TickSession {
        address payer;
        bytes32 sellerIdentity;
        uint256 tickAmount;
        uint8 ticks;
        uint8 released;
        bool halted;
        bool closed;
        uint64 openedAt;
        uint64 tickDeadline; // seconds per tick: tick i (0-based) must be signed by openedAt + (i + 1) * tickDeadline
        bytes32 verifierPkHash;
    }

    uint8 public constant MAX_TICKS = 10;
    uint32 public constant TICK_VERSION = 1;
    bytes32 public constant TICK_TYPEHASH = keccak256("Tick(bytes32 id,uint8 index,uint32 version,uint64 sigDeadline)");
    bytes32 public constant TICK_FAIL_TYPEHASH = keccak256("TickFail(bytes32 id,uint8 index,uint32 version,uint64 sigDeadline)");

    IPQVerifier public immutable pqVerifier;
    mapping(bytes32 => TickSession) internal tickSessions;

    event TicksOpened(bytes32 indexed id, address indexed payer, bytes32 indexed sellerIdentity, uint256 tickAmount, uint8 ticks, uint64 tickDeadline, bytes32 verifierPkHash);
    event TickReleased(bytes32 indexed id, uint8 index, uint256 seller, uint256 fee, address sellerPayout);
    event TicksHalted(bytes32 indexed id, uint8 index);
    event TicksRefunded(bytes32 indexed id, uint256 amount);

    error BadTick();
    error SignatureExpired();
    error BadPqKey();
    error BadPqSignature();
    error SessionHalted();
    error NotRefundable();

    IERC20 public immutable token;
    IPaymentIdentity public immutable identity;
    address public immutable feeReserve;
    uint256 public immutable feeBps;
    mapping(bytes32 => Session) internal sessions;

    event SessionOpened(bytes32 indexed id, address indexed payer, bytes32 indexed sellerIdentity, uint64 duration, uint256 amount);
    event SessionClosed(bytes32 indexed id, uint64 elapsed, uint256 gross, uint256 fee, uint256 seller, uint256 refund, address sellerPayout);

    error ZeroAddress();
    error BadParams();
    error SessionExists();
    error NoSession();
    error AlreadyClosed();
    error NotParty();
    error NotEnded();
    error IdentityFrozen();
    error PaymentNotReceived();

    constructor(address token_, address identity_, address pqVerifier_, address feeReserve_, uint256 feeBps_) EIP712("ONCE", "1") {
        if (token_ == address(0) || identity_ == address(0) || pqVerifier_ == address(0) || feeReserve_ == address(0)) revert ZeroAddress();
        pqVerifier = IPQVerifier(pqVerifier_);
        if (feeBps_ > MAX_FEE_BPS) revert BadParams();
        token = IERC20(token_);
        identity = IPaymentIdentity(identity_);
        feeReserve = feeReserve_;
        feeBps = feeBps_;
    }

    /// @notice The EIP-3009 nonce the payer must sign: binds chain, this contract, session id, payer, seller, duration, amount.
    function authorizationNonce(bytes32 id, address payer, bytes32 sellerIdentity, uint64 duration, uint256 amount)
        public
        view
        returns (bytes32)
    {
        return keccak256(abi.encode(NONCE_DOMAIN, block.chainid, address(this), id, payer, sellerIdentity, duration, amount));
    }

    /// @notice Open a session: redeems the payer's receiveWithAuthorization (to = this) and starts the clock. Anyone may relay.
    function open(
        bytes32 id,
        address payer,
        bytes32 sellerIdentity,
        uint64 duration,
        uint256 amount,
        Auth calldata a
    ) external nonReentrant {
        if (payer == address(0) || duration == 0 || amount == 0) revert BadParams();
        if (sessions[id].payer != address(0)) revert SessionExists();
        identity.payoutOf(sellerIdentity); // reverts if unknown or frozen at open
        sessions[id] = Session(payer, sellerIdentity, uint64(block.timestamp), duration, amount, false);
        emit SessionOpened(id, payer, sellerIdentity, duration, amount);
        uint256 before = token.balanceOf(address(this));
        IERC3009(address(token)).receiveWithAuthorization(
            payer, address(this), amount, a.validAfter, a.validBefore,
            authorizationNonce(id, payer, sellerIdentity, duration, amount), a.v, a.r, a.s
        );
        if (token.balanceOf(address(this)) != before + amount) revert PaymentNotReceived();
    }

    /// @notice Stop early: payer or the seller's current payout address. Pays the elapsed share, refunds the rest.
    function stop(bytes32 id) external nonReentrant {
        Session storage ss = _live(id);
        if (msg.sender != ss.payer && msg.sender != identity.payoutOf(ss.sellerIdentity)) revert NotParty();
        uint256 el = block.timestamp - ss.startTime;
        _close(id, ss, el < ss.duration ? uint64(el) : ss.duration);
    }

    /// @notice Anyone, after the session's end: pays the full amount (minus fee) to the seller.
    function release(bytes32 id) external nonReentrant {
        Session storage ss = _live(id);
        if (block.timestamp < uint256(ss.startTime) + ss.duration) revert NotEnded();
        _close(id, ss, ss.duration);
    }

    function sessionOf(bytes32 id) external view returns (Session memory) {
        return sessions[id];
    }

    function _live(bytes32 id) internal view returns (Session storage ss) {
        ss = sessions[id];
        if (ss.payer == address(0)) revert NoSession();
        if (ss.closed) revert AlreadyClosed();
    }

    function _close(bytes32 id, Session storage ss, uint64 elapsed) internal {
        if (identity.isFrozen(ss.sellerIdentity)) revert IdentityFrozen();
        address sellerPayout = identity.payoutOf(ss.sellerIdentity);
        uint256 gross = ss.amount * elapsed / ss.duration;
        uint256 fee = gross * feeBps / 10_000;
        uint256 refund = ss.amount - gross;
        ss.closed = true; // effects before interactions
        emit SessionClosed(id, elapsed, gross, fee, gross - fee, refund, sellerPayout);
        if (gross - fee != 0) token.safeTransfer(sellerPayout, gross - fee);
        if (fee != 0) token.safeTransfer(feeReserve, fee);
        if (refund != 0) token.safeTransfer(ss.payer, refund);
    }

    // ---------------------------------------------------------------- verified-tick mode

    /// @notice The EIP-3009 nonce for a tick session: binds every term the payer agrees to.
    function tickAuthorizationNonce(
        bytes32 id, address payer, bytes32 sellerIdentity, uint256 tickAmount, uint8 ticks, uint64 tickDeadline, bytes32 verifierPkHash
    ) public view returns (bytes32) {
        return keccak256(abi.encode(NONCE_DOMAIN, block.chainid, address(this), id, payer, sellerIdentity, tickAmount, ticks, tickDeadline, verifierPkHash));
    }

    function tickDigest(bytes32 id, uint8 index, uint64 sigDeadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(TICK_TYPEHASH, id, index, TICK_VERSION, sigDeadline)));
    }

    function tickFailDigest(bytes32 id, uint8 index, uint64 sigDeadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(TICK_FAIL_TYPEHASH, id, index, TICK_VERSION, sigDeadline)));
    }

    /// @notice Open a tick session: escrows tickAmount × ticks via the payer's receiveWithAuthorization. Anyone may relay.
    function openTicks(
        bytes32 id,
        address payer,
        bytes32 sellerIdentity,
        uint256 tickAmount,
        uint8 ticks,
        uint64 tickDeadline,
        bytes32 verifierPkHash,
        Auth calldata a
    ) external nonReentrant {
        if (payer == address(0) || tickAmount == 0 || ticks == 0 || ticks > MAX_TICKS || tickDeadline == 0 || verifierPkHash == bytes32(0)) revert BadParams();
        if (tickSessions[id].payer != address(0) || sessions[id].payer != address(0)) revert SessionExists();
        identity.payoutOf(sellerIdentity); // reverts if unknown or frozen
        tickSessions[id] = TickSession(payer, sellerIdentity, tickAmount, ticks, 0, false, false, uint64(block.timestamp), tickDeadline, verifierPkHash);
        emit TicksOpened(id, payer, sellerIdentity, tickAmount, ticks, tickDeadline, verifierPkHash);
        _pullTicks(id, a);
    }

    function _pullTicks(bytes32 id, Auth calldata a) internal {
        TickSession storage t = tickSessions[id];
        uint256 total = t.tickAmount * t.ticks;
        bytes32 nonce = tickAuthorizationNonce(id, t.payer, t.sellerIdentity, t.tickAmount, t.ticks, t.tickDeadline, t.verifierPkHash);
        uint256 before = token.balanceOf(address(this));
        IERC3009(address(token)).receiveWithAuthorization(t.payer, address(this), total, a.validAfter, a.validBefore, nonce, a.v, a.r, a.s);
        if (token.balanceOf(address(this)) != before + total) revert PaymentNotReceived();
    }

    /// @notice Release tick `index` (must be the next one) on the pinned verifier's ML-DSA signature over `Tick`.
    function releaseTick(bytes32 id, uint8 index, uint64 sigDeadline, bytes calldata verifierPk, bytes calldata verifierSig) external nonReentrant {
        TickSession storage t = _liveTicks(id);
        if (index != t.released) revert BadTick();
        if (block.timestamp > _tickDue(t, index)) revert NotRefundable(); // missed its deadline: only refund remains
        _checkVerifier(t, tickDigest(id, index, sigDeadline), sigDeadline, verifierPk, verifierSig);
        if (identity.isFrozen(t.sellerIdentity)) revert IdentityFrozen();
        address sellerPayout = identity.payoutOf(t.sellerIdentity);
        uint256 fee = t.tickAmount * feeBps / 10_000;
        t.released = index + 1; // effects before interactions
        if (t.released == t.ticks) t.closed = true;
        emit TickReleased(id, index, t.tickAmount - fee, fee, sellerPayout);
        token.safeTransfer(sellerPayout, t.tickAmount - fee);
        if (fee != 0) token.safeTransfer(feeReserve, fee);
    }

    /// @notice Halt on the verifier's ML-DSA signature over `TickFail` for the next tick. Nothing further is released.
    function halt(bytes32 id, uint8 index, uint64 sigDeadline, bytes calldata verifierPk, bytes calldata verifierSig) external {
        TickSession storage t = _liveTicks(id);
        if (index != t.released) revert BadTick();
        _checkVerifier(t, tickFailDigest(id, index, sigDeadline), sigDeadline, verifierPk, verifierSig);
        t.halted = true;
        emit TicksHalted(id, index);
    }

    /// @notice Anyone, after a halt or once the next tick missed its deadline: returns the unreleased escrow to the payer.
    function refundRemaining(bytes32 id) external nonReentrant {
        TickSession storage t = tickSessions[id];
        if (t.payer == address(0)) revert NoSession();
        if (t.closed) revert AlreadyClosed();
        if (!t.halted && block.timestamp <= _tickDue(t, t.released)) revert NotRefundable();
        uint256 rest = t.tickAmount * (t.ticks - t.released);
        t.closed = true;
        emit TicksRefunded(id, rest);
        token.safeTransfer(t.payer, rest);
    }

    function tickSessionOf(bytes32 id) external view returns (TickSession memory) {
        return tickSessions[id];
    }

    function _tickDue(TickSession storage t, uint8 index) internal view returns (uint256) {
        return uint256(t.openedAt) + (uint256(index) + 1) * t.tickDeadline;
    }

    function _liveTicks(bytes32 id) internal view returns (TickSession storage t) {
        t = tickSessions[id];
        if (t.payer == address(0)) revert NoSession();
        if (t.closed) revert AlreadyClosed();
        if (t.halted) revert SessionHalted();
    }

    function _checkVerifier(TickSession storage t, bytes32 digest, uint64 sigDeadline, bytes calldata pk, bytes calldata sig) internal view {
        if (block.timestamp > sigDeadline) revert SignatureExpired();
        if (keccak256(pk) != t.verifierPkHash) revert BadPqKey();
        if (!pqVerifier.verify(pk, abi.encodePacked(digest), sig)) revert BadPqSignature();
    }
}
