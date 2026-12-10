// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {State, Shipment, Claim, IOnceRegistry, IPaymentIdentity, IOnceSettlement} from "./interfaces/IOnce.sol";

/// @title OnceFinance
/// @notice Pooled financing claims. A shipment can carry one financing claim, ever. Lenders pool
///         tUSD8 in escrow; when the target is reached it goes to the exporter's payout in the same tx.
contract OnceFinance is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint8 public constant MAX_CONTRIBUTORS = 10;

    IOnceRegistry public immutable registry;
    IPaymentIdentity public immutable identity;
    IERC20 public immutable token;

    mapping(bytes32 => Claim) internal _claims;
    mapping(bytes32 => address[]) internal _lenders;
    mapping(bytes32 => mapping(address => uint256)) internal _contribution;
    mapping(bytes32 => mapping(address => bool)) internal _withdrawn;
    /// @notice keccak256 of each lender's ML-DSA-65-signed financing terms (signed and kept off-chain).
    mapping(bytes32 => mapping(address => bytes32)) public termsHashOf;

    event ClaimOpened(bytes32 indexed shipmentId, uint256 target, uint256 repayment, uint64 expiry, uint8 maxContributors);
    event Contributed(bytes32 indexed shipmentId, address indexed lender, uint256 amount, uint256 raised);
    event ClaimFunded(bytes32 indexed shipmentId, address indexed payout, uint256 target);
    event ClaimExpired(bytes32 indexed shipmentId, uint256 raised);
    event TermsRecorded(bytes32 indexed shipmentId, address indexed lender, bytes32 termsHash);
    event ExpiredWithdrawal(bytes32 indexed shipmentId, address indexed lender, uint256 amount);

    error ZeroAddress();
    error NotExporter();
    error BadState(State state);
    error ClaimExists();
    error NoClaim();
    error BadTerms();
    error ClaimExpiredError();
    error NotExpired();
    error ZeroAmount();
    error OverTarget();
    error TooManyContributors();
    error NothingToWithdraw();

    /// @param registry_ OnceRegistry.
    /// @param identity_ PaymentIdentity.
    /// @param token_ tUSD8.
    constructor(address registry_, address identity_, address token_) {
        if (registry_ == address(0) || identity_ == address(0) || token_ == address(0)) revert ZeroAddress();
        registry = IOnceRegistry(registry_);
        identity = IPaymentIdentity(identity_);
        token = IERC20(token_);
    }

    /// @notice Open the shipment's one and only financing claim. Exporter payout address only.
    /// @param shipmentId Shipment id (state Registered).
    /// @param target Amount to raise (base units).
    /// @param repayment Amount lenders receive at settlement (> target).
    /// @param expiry Unix time after which unfunded contributions can be withdrawn.
    /// @param maxContributors Maximum number of distinct lenders (1–10).
    function openClaim(bytes32 shipmentId, uint256 target, uint256 repayment, uint64 expiry, uint8 maxContributors)
        external
    {
        Shipment memory s = registry.getShipment(shipmentId);
        if (s.state != State.Registered) revert BadState(s.state);
        if (msg.sender != identity.payoutOf(s.exporterIdentity)) revert NotExporter();
        if (_claims[shipmentId].exists) revert ClaimExists();
        uint256 fee = s.amount * IOnceSettlement(registry.settlement()).feeBps() / 10_000;
        if (
            target == 0 || repayment <= target || repayment + fee > s.amount || expiry <= block.timestamp
                || maxContributors == 0 || maxContributors > MAX_CONTRIBUTORS
        ) revert BadTerms();

        _claims[shipmentId] = Claim({
            target: target,
            repayment: repayment,
            raised: 0,
            expiry: expiry,
            maxContributors: maxContributors,
            exists: true,
            funded: false
        });
        emit ClaimOpened(shipmentId, target, repayment, expiry, maxContributors);
        registry.setState(shipmentId, State.FinancingOpen);
    }

    /// @notice Contribute tUSD8 (requires prior approval). Completing the target pays the exporter.
    /// @param shipmentId Shipment id.
    /// @param amount Contribution in base units.
    function contribute(bytes32 shipmentId, uint256 amount) external nonReentrant {
        _contribute(shipmentId, amount);
    }

    /// @notice Contribute and record the hash of the lender's ML-DSA-65-signed financing terms.
    /// @param termsHash keccak256 of the signed terms document (off-chain); must be non-zero.
    function contribute(bytes32 shipmentId, uint256 amount, bytes32 termsHash) external nonReentrant {
        if (termsHash == bytes32(0)) revert BadTerms();
        termsHashOf[shipmentId][msg.sender] = termsHash;
        emit TermsRecorded(shipmentId, msg.sender, termsHash);
        _contribute(shipmentId, amount);
    }

    /// @notice Contribute with an EIP-2612 permit in the same transaction.
    /// @dev A failed permit (e.g. front-run) is ignored; the transfer then relies on the allowance.
    function contribute(bytes32 shipmentId, uint256 amount, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external
        nonReentrant
    {
        try IERC20Permit(address(token)).permit(msg.sender, address(this), amount, deadline, v, r, s) {} catch {}
        _contribute(shipmentId, amount);
    }

    /// @notice After expiry of an unfunded claim, withdraw your contribution (once).
    ///         The first call moves the shipment to FinancingExpired.
    /// @param shipmentId Shipment id.
    function withdrawExpired(bytes32 shipmentId) external nonReentrant {
        Claim storage c = _claims[shipmentId];
        if (!c.exists) revert NoClaim();
        State st = registry.stateOf(shipmentId);
        bool transitioned;
        if (st == State.FinancingOpen) {
            if (block.timestamp < c.expiry) revert NotExpired();
            transitioned = true;
        } else if (st != State.FinancingExpired) {
            revert BadState(st);
        }
        uint256 amt = _withdrawn[shipmentId][msg.sender] ? 0 : _contribution[shipmentId][msg.sender];
        if (amt == 0 && !transitioned) revert NothingToWithdraw();

        if (amt != 0) _withdrawn[shipmentId][msg.sender] = true;
        if (transitioned) {
            emit ClaimExpired(shipmentId, c.raised);
            registry.setState(shipmentId, State.FinancingExpired);
        }
        if (amt != 0) {
            emit ExpiredWithdrawal(shipmentId, msg.sender, amt);
            token.safeTransfer(msg.sender, amt);
        }
    }

    // ------------------------------------------------------------------ views

    /// @notice The shipment's claim (exists == false if none).
    function claimOf(bytes32 shipmentId) external view returns (Claim memory) {
        return _claims[shipmentId];
    }

    /// @notice Lenders and their contributions (at most 10 entries).
    function contributionsOf(bytes32 shipmentId) external view returns (address[] memory lenders, uint256[] memory amounts) {
        lenders = _lenders[shipmentId];
        amounts = new uint256[](lenders.length);
        for (uint256 i; i < lenders.length; ++i) {
            amounts[i] = _contribution[shipmentId][lenders[i]];
        }
    }

    /// @notice One lender's contribution.
    function contributionOf(bytes32 shipmentId, address lender) external view returns (uint256) {
        return _contribution[shipmentId][lender];
    }

    /// @notice True if `lender` already withdrew from an expired claim.
    function hasWithdrawn(bytes32 shipmentId, address lender) external view returns (bool) {
        return _withdrawn[shipmentId][lender];
    }

    // ------------------------------------------------------------------ internal

    function _contribute(bytes32 shipmentId, uint256 amount) internal {
        State st = registry.stateOf(shipmentId);
        if (st != State.FinancingOpen) revert BadState(st);
        Claim storage c = _claims[shipmentId];
        if (block.timestamp >= c.expiry) revert ClaimExpiredError();
        if (amount == 0) revert ZeroAmount();
        if (c.raised + amount > c.target) revert OverTarget();
        if (_contribution[shipmentId][msg.sender] == 0) {
            if (_lenders[shipmentId].length >= c.maxContributors) revert TooManyContributors();
            _lenders[shipmentId].push(msg.sender);
        }
        _contribution[shipmentId][msg.sender] += amount;
        c.raised += amount;
        emit Contributed(shipmentId, msg.sender, amount, c.raised);

        bool complete = c.raised == c.target;
        address payout;
        if (complete) {
            payout = identity.payoutOf(registry.getShipment(shipmentId).exporterIdentity);
            c.funded = true;
            emit ClaimFunded(shipmentId, payout, c.target);
            registry.setState(shipmentId, State.Financed);
        }
        token.safeTransferFrom(msg.sender, address(this), amount);
        if (complete) token.safeTransfer(payout, c.target);
    }
}
