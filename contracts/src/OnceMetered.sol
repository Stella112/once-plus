// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC3009, IPaymentIdentity} from "./interfaces/IOnce.sol";

/// @title OnceMetered
/// @notice Recipe 3, time-metered escrow. The payer escrows `amount` with one EIP-3009 authorization (relayable; the payer
///         needs no gas). On stop or at the end, the seller is paid for the time actually used (minus the fee) at its
///         PaymentIdentity payout, and the payer gets the unused part back. Σ out == amount. Reuses PaymentIdentity,
///         the fee reserve and settlement's nonce binding. The core contracts are untouched.
contract OnceMetered is ReentrancyGuard {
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

    constructor(address token_, address identity_, address feeReserve_, uint256 feeBps_) {
        if (token_ == address(0) || identity_ == address(0) || feeReserve_ == address(0)) revert ZeroAddress();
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
}
