// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC3009, IPaymentIdentity} from "./interfaces/IOnce.sol";

/// @title OncePurchases
/// @notice Recipe 4, shared purchasing. Several agents or businesses fund one purchase: an obligation with a target price,
///         an expiry and up to 10 funders, each paying with one relayable EIP-3009 authorization (no gas for funders).
///         When the target is met, the opener (the confirmer) confirms delivery and the seller is paid through the
///         Waterfall (fee reserve, then seller at its PaymentIdentity payout). If the target is missed by the expiry,
///         verification fails, or delivery is not confirmed by `deliverBy`, every funder is refunded their contribution
///         (pro rata, in one call). Funders are co-buyers: there is no repayment premium.
contract OncePurchases is ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant NONCE_DOMAIN = keccak256("ONCE_PURCHASES_V1");
    uint8 public constant MAX_FUNDERS = 10;
    uint256 public constant MAX_FEE_BPS = 1_000;

    enum State { None, Open, Funded, Paid, Refunded }

    struct Purchase {
        address confirmer;
        bytes32 sellerIdentity;
        uint256 target;
        uint256 raised;
        uint64 expiry;
        uint64 deliverBy;
        uint8 maxFunders;
        State state;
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
    address public immutable feeReserve;
    uint256 public immutable feeBps;
    uint256 public purchaseCount;
    mapping(bytes32 => Purchase) internal purchases;
    mapping(bytes32 => address[]) internal funders;
    mapping(bytes32 => mapping(address => uint256)) public contributionOf;

    event PurchaseOpened(bytes32 indexed id, address indexed confirmer, bytes32 indexed sellerIdentity, uint256 target, uint64 expiry, uint64 deliverBy, uint8 maxFunders);
    event Contributed(bytes32 indexed id, address indexed funder, uint256 amount, uint256 raised);
    event Funded(bytes32 indexed id, uint256 raised);
    event Distribution(bytes32 indexed id, uint256 index, address indexed recipient, uint256 amount, uint8 kind); // kind 1 FeeReserve, 2 Seller
    event Refunded(bytes32 indexed id, address indexed funder, uint256 amount);
    event VerificationFailed(bytes32 indexed id);

    error ZeroAddress();
    error BadParams();
    error BadState();
    error Expired();
    error OverTarget();
    error TooManyFunders();
    error NotConfirmer();
    error NotRefundable();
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

    /// @notice Open a shared purchase. The caller becomes the confirmer (confirms delivery or reports a failed verification).
    function open(bytes32 sellerIdentity, uint256 target, uint64 expiry, uint64 deliverBy, uint8 maxFunders) external returns (bytes32 id) {
        if (target == 0 || expiry <= block.timestamp || deliverBy < expiry || maxFunders == 0 || maxFunders > MAX_FUNDERS) revert BadParams();
        identity.payoutOf(sellerIdentity); // reverts for an unknown or frozen seller
        id = keccak256(abi.encode(block.chainid, address(this), ++purchaseCount));
        purchases[id] = Purchase(msg.sender, sellerIdentity, target, 0, expiry, deliverBy, maxFunders, State.Open);
        emit PurchaseOpened(id, msg.sender, sellerIdentity, target, expiry, deliverBy, maxFunders);
    }

    /// @notice The EIP-3009 nonce a funder signs: binds chain, contract, purchase, funder, amount and attempt.
    function authorizationNonce(bytes32 id, address funder, uint256 amount, bytes32 attemptId) public view returns (bytes32) {
        return keccak256(abi.encode(NONCE_DOMAIN, block.chainid, address(this), id, funder, amount, attemptId));
    }

    /// @notice Contribute with the funder's receiveWithAuthorization (to = this). Anyone may relay it.
    function contribute(bytes32 id, address funder, uint256 amount, bytes32 attemptId, Auth calldata a) external nonReentrant {
        Purchase storage p = purchases[id];
        if (p.state != State.Open) revert BadState();
        if (block.timestamp > p.expiry) revert Expired();
        if (amount == 0 || funder == address(0)) revert BadParams();
        if (p.raised + amount > p.target) revert OverTarget();
        if (contributionOf[id][funder] == 0) {
            if (funders[id].length >= p.maxFunders) revert TooManyFunders();
            funders[id].push(funder);
        }
        contributionOf[id][funder] += amount;
        p.raised += amount;
        emit Contributed(id, funder, amount, p.raised);
        if (p.raised == p.target) {
            p.state = State.Funded;
            emit Funded(id, p.raised);
        }
        uint256 before = token.balanceOf(address(this));
        IERC3009(address(token)).receiveWithAuthorization(
            funder, address(this), amount, a.validAfter, a.validBefore, authorizationNonce(id, funder, amount, attemptId), a.v, a.r, a.s
        );
        if (token.balanceOf(address(this)) != before + amount) revert PaymentNotReceived();
    }

    /// @notice Delivery confirmed by the confirmer: Waterfall in one transaction (fee reserve, then the seller's payout).
    function confirm(bytes32 id) external nonReentrant {
        Purchase storage p = purchases[id];
        if (msg.sender != p.confirmer) revert NotConfirmer();
        if (p.state != State.Funded || block.timestamp > p.deliverBy) revert BadState();
        if (identity.isFrozen(p.sellerIdentity)) revert IdentityFrozen();
        address seller = identity.payoutOf(p.sellerIdentity);
        uint256 fee = p.raised * feeBps / 10_000;
        p.state = State.Paid;
        emit Distribution(id, 0, feeReserve, fee, 1);
        emit Distribution(id, 1, seller, p.raised - fee, 2);
        if (fee != 0) token.safeTransfer(feeReserve, fee);
        token.safeTransfer(seller, p.raised - fee);
    }

    /// @notice The confirmer reports that verification failed: the purchase becomes refundable.
    function failVerification(bytes32 id) external nonReentrant {
        Purchase storage p = purchases[id];
        if (msg.sender != p.confirmer) revert NotConfirmer();
        if (p.state != State.Open && p.state != State.Funded) revert BadState();
        p.state = State.Refunded;
        emit VerificationFailed(id);
        _refundAll(id);
    }

    /// @notice Anyone: refund every funder if the target was missed by the expiry, or delivery was not confirmed by deliverBy.
    function refund(bytes32 id) external nonReentrant {
        Purchase storage p = purchases[id];
        bool missed = p.state == State.Open && block.timestamp > p.expiry;
        bool late = p.state == State.Funded && block.timestamp > p.deliverBy;
        if (!missed && !late) revert NotRefundable();
        p.state = State.Refunded;
        _refundAll(id);
    }

    function _refundAll(bytes32 id) internal {
        address[] storage fs = funders[id];
        for (uint256 i = 0; i < fs.length; i++) { // bounded by maxFunders ≤ 10
            uint256 amt = contributionOf[id][fs[i]];
            if (amt == 0) continue;
            contributionOf[id][fs[i]] = 0;
            emit Refunded(id, fs[i], amt);
            token.safeTransfer(fs[i], amt);
        }
    }

    function purchaseOf(bytes32 id) external view returns (Purchase memory) { return purchases[id]; }
    function fundersOf(bytes32 id) external view returns (address[] memory) { return funders[id]; }
}
