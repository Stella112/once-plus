// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IPQVerifier} from "./interfaces/IPQVerifier.sol";
import {
    State,
    Shipment,
    Carrier,
    Claim,
    IOnceRegistry,
    IOnceFinance,
    IPaymentIdentity,
    IERC3009
} from "./interfaces/IOnce.sol";

/// @title OnceSettlement
/// @notice Delivery confirmation and one-transaction settlement: the importer's EIP-3009
///         authorization is redeemed and every lender, the fee reserve and the exporter are paid in
///         the same transaction (the Waterfall), then BL control moves to the importer.
contract OnceSettlement is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant DELIVERY_TYPEHASH = keccak256("Delivery(bytes32 shipmentId,uint32 version,uint64 sigDeadline)");
    bytes32 public constant FAILURE_TYPEHASH = keccak256("Failure(bytes32 shipmentId,uint32 version,uint64 sigDeadline)");
    bytes32 public constant NONCE_DOMAIN = keccak256("ONCE_SETTLEMENT_V1");
    uint256 public constant MAX_FEE_BPS = 1_000;

    /// @notice Recipient kind in a `Distribution` event.
    enum Kind {
        Lender,
        FeeReserve,
        Exporter
    }

    IOnceRegistry public immutable registry;
    IOnceFinance public immutable finance;
    IPaymentIdentity public immutable identity;
    IERC20 public immutable token;
    address public immutable feeReserve;
    uint256 public immutable feeBps;
    address public immutable arbiter;
    IPQVerifier public immutable pqVerifier;
    bytes32 public immutable verifierPkHash;

    /// @notice Escrowed importer payment per shipment (from `deposit`).
    mapping(bytes32 => uint256) public escrowOf;

    event DeliveryConfirmed(bytes32 indexed shipmentId, uint32 version);
    event Deposited(bytes32 indexed shipmentId, address indexed payer, uint256 amount, bytes32 attemptId);
    event Settled(bytes32 indexed shipmentId, address indexed payer, uint256 amount, bytes32 attemptId);
    event Released(bytes32 indexed shipmentId, uint256 amount);
    event Distribution(bytes32 indexed shipmentId, uint256 index, address indexed recipient, uint256 amount, Kind kind);
    event ControlTransferred(bytes32 indexed shipmentId, address indexed importer);
    event Cancelled(bytes32 indexed shipmentId, address indexed by, uint256 refunded);
    event Refunded(bytes32 indexed shipmentId, address indexed importer, uint256 amount, bool byAttestation);
    event DisputeOpened(bytes32 indexed shipmentId, address indexed by);
    event DisputeResolved(bytes32 indexed shipmentId, bool delivered);
    event Defaulted(bytes32 indexed shipmentId, uint256 outstanding);

    error ZeroAddress();
    error FeeTooHigh();
    error BadState(State state);
    error SignatureExpired();
    error BadEcdsaSignature();
    error CarrierInactive();
    error IdentityFrozen();
    error AlreadyEscrowed();
    error NoEscrow();
    error NotExporter();
    error PaymentNotReceived();
    error Underpaid();
    error BadPqKey();
    error BadPqSignature();
    error NotArbiter();
    error NotParty();
    error TooEarly();

    /// @param registry_ OnceRegistry.
    /// @param finance_ OnceFinance.
    /// @param identity_ PaymentIdentity.
    /// @param token_ tUSD8 (EIP-3009).
    /// @param feeReserve_ Protocol fee recipient.
    /// @param feeBps_ Protocol fee in basis points (≤ 1000).
    /// @param arbiter_ Dispute arbiter.
    /// @param pqVerifier_ ML-DSA-65 verifier adapter.
    /// @param verifierPkHash_ keccak256 of the independent verifier's ML-DSA-65 public key.
    constructor(
        address registry_,
        address finance_,
        address identity_,
        address token_,
        address feeReserve_,
        uint256 feeBps_,
        address arbiter_,
        address pqVerifier_,
        bytes32 verifierPkHash_
    ) EIP712("ONCE Settlement", "1") {
        if (
            registry_ == address(0) || finance_ == address(0) || identity_ == address(0) || token_ == address(0)
                || feeReserve_ == address(0) || arbiter_ == address(0) || pqVerifier_ == address(0)
                || verifierPkHash_ == bytes32(0)
        ) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        registry = IOnceRegistry(registry_);
        finance = IOnceFinance(finance_);
        identity = IPaymentIdentity(identity_);
        token = IERC20(token_);
        feeReserve = feeReserve_;
        feeBps = feeBps_;
        arbiter = arbiter_;
        pqVerifier = IPQVerifier(pqVerifier_);
        verifierPkHash = verifierPkHash_;
    }

    // ------------------------------------------------------------------ digests / nonce

    /// @notice EIP-712 digest of a carrier `Delivery` confirmation.
    function deliveryDigest(bytes32 shipmentId, uint32 version, uint64 sigDeadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(DELIVERY_TYPEHASH, shipmentId, version, sigDeadline)));
    }

    /// @notice EIP-712 digest of a verifier `Failure` attestation (also the ML-DSA message).
    function failureDigest(bytes32 shipmentId, uint32 version, uint64 sigDeadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(FAILURE_TYPEHASH, shipmentId, version, sigDeadline)));
    }

    /// @notice EIP-3009 nonce this contract will redeem for a shipment and attempt.
    /// @dev keccak256(abi.encode(keccak256("ONCE_SETTLEMENT_V1"), chainid, this, shipmentId, version, payer, amount, attemptId)).
    function authorizationNonce(bytes32 shipmentId, uint32 version, address payer, uint256 amount, bytes32 attemptId)
        public
        view
        returns (bytes32)
    {
        return keccak256(abi.encode(NONCE_DOMAIN, block.chainid, address(this), shipmentId, version, payer, amount, attemptId));
    }

    // ------------------------------------------------------------------ delivery

    /// @notice Record delivery with the carrier's ECDSA signature. Registered or Financed → Delivered.
    /// @param shipmentId Shipment id.
    /// @param sigDeadline Signature expiry.
    /// @param carrierEcdsaSig Carrier signature over `deliveryDigest(shipmentId, version, sigDeadline)`.
    function confirmDelivery(bytes32 shipmentId, uint64 sigDeadline, bytes calldata carrierEcdsaSig) external {
        Shipment memory sh = registry.getShipment(shipmentId);
        if (sh.state != State.Registered && sh.state != State.Financed) revert BadState(sh.state);
        if (sigDeadline < block.timestamp) revert SignatureExpired();
        Carrier memory c = registry.getCarrier(sh.carrierId);
        if (!c.active) revert CarrierInactive();
        (address signer, ECDSA.RecoverError err,) =
            ECDSA.tryRecover(deliveryDigest(shipmentId, sh.version, sigDeadline), carrierEcdsaSig);
        if (err != ECDSA.RecoverError.NoError || signer != c.ecdsaSigner) revert BadEcdsaSignature();
        emit DeliveryConfirmed(shipmentId, sh.version);
        registry.setState(shipmentId, State.Delivered);
    }

    // ------------------------------------------------------------------ payment

    /// @notice Settle a delivered shipment in one transaction from the importer's EIP-3009 authorization.
    /// @param shipmentId Shipment id (state Delivered, no escrow).
    /// @param attemptId Caller-chosen attempt id bound into the nonce.
    /// @param validAfter EIP-3009 validAfter.
    /// @param validBefore EIP-3009 validBefore.
    /// @param v Signature v.
    /// @param r Signature r.
    /// @param s Signature s.
    function settle(
        bytes32 shipmentId,
        bytes32 attemptId,
        uint256 validAfter,
        uint256 validBefore,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant {
        Shipment memory sh = registry.getShipment(shipmentId);
        if (sh.state != State.Delivered) revert BadState(sh.state);
        if (escrowOf[shipmentId] != 0) revert AlreadyEscrowed();
        if (identity.isFrozen(sh.exporterIdentity)) revert IdentityFrozen();
        registry.setState(shipmentId, State.Settled);
        emit Settled(shipmentId, sh.importer, sh.amount, attemptId);
        _pull(shipmentId, sh, attemptId, validAfter, validBefore, v, r, s);
        _distribute(shipmentId, sh, sh.amount);
    }

    /// @notice Escrow the importer's payment before delivery (Registered, FinancingOpen or Financed).
    /// @param shipmentId Shipment id.
    /// @param attemptId Caller-chosen attempt id bound into the nonce.
    /// @param validAfter EIP-3009 validAfter.
    /// @param validBefore EIP-3009 validBefore.
    /// @param v Signature v.
    /// @param r Signature r.
    /// @param s Signature s.
    function deposit(
        bytes32 shipmentId,
        bytes32 attemptId,
        uint256 validAfter,
        uint256 validBefore,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant {
        Shipment memory sh = registry.getShipment(shipmentId);
        if (sh.state != State.Registered && sh.state != State.FinancingOpen && sh.state != State.Financed) {
            revert BadState(sh.state);
        }
        if (escrowOf[shipmentId] != 0) revert AlreadyEscrowed();
        escrowOf[shipmentId] = sh.amount;
        emit Deposited(shipmentId, sh.importer, sh.amount, attemptId);
        _pull(shipmentId, sh, attemptId, validAfter, validBefore, v, r, s);
    }

    /// @notice Distribute escrow once the shipment is Delivered. Anyone may call.
    /// @param shipmentId Shipment id.
    function release(bytes32 shipmentId) external nonReentrant {
        Shipment memory sh = registry.getShipment(shipmentId);
        if (sh.state != State.Delivered) revert BadState(sh.state);
        uint256 esc = escrowOf[shipmentId];
        if (esc == 0) revert NoEscrow();
        if (identity.isFrozen(sh.exporterIdentity)) revert IdentityFrozen();
        escrowOf[shipmentId] = 0;
        registry.setState(shipmentId, State.Settled);
        emit Released(shipmentId, esc);
        _distribute(shipmentId, sh, esc);
    }

    // ------------------------------------------------------------------ remedies

    /// @notice Return escrow to the importer for an unfinanced, undelivered shipment, either after
    ///         `verifyDeadline` or immediately with the verifier's ML-DSA `Failure` attestation.
    /// @param shipmentId Shipment id (state Registered or FinancingExpired, escrowed).
    /// @param sigDeadline Attestation expiry (ignored after verifyDeadline).
    /// @param verifierPk Verifier ML-DSA-65 public key (ignored after verifyDeadline).
    /// @param verifierSig Verifier ML-DSA-65 signature over `failureDigest` (ignored after verifyDeadline).
    function refund(bytes32 shipmentId, uint64 sigDeadline, bytes calldata verifierPk, bytes calldata verifierSig)
        external
        nonReentrant
    {
        Shipment memory sh = registry.getShipment(shipmentId);
        if (sh.state != State.Registered && sh.state != State.FinancingExpired) revert BadState(sh.state);
        uint256 esc = escrowOf[shipmentId];
        if (esc == 0) revert NoEscrow();
        bool byAttestation = block.timestamp <= sh.verifyDeadline;
        if (byAttestation) {
            if (sigDeadline < block.timestamp) revert SignatureExpired();
            if (keccak256(verifierPk) != verifierPkHash) revert BadPqKey();
            bytes32 digest = failureDigest(shipmentId, sh.version, sigDeadline);
            if (!pqVerifier.verify(verifierPk, abi.encodePacked(digest), verifierSig)) revert BadPqSignature();
        }
        escrowOf[shipmentId] = 0;
        registry.setState(shipmentId, State.Refunded);
        emit Refunded(shipmentId, sh.importer, esc, byAttestation);
        token.safeTransfer(sh.importer, esc);
    }

    /// @notice Cancel an obligation that has never had a financing claim (state Registered).
    ///         Exporter payout address only. Any escrow goes back to the importer.
    ///         Financed or claim-open obligations cannot be cancelled; they go to dispute instead.
    /// @param shipmentId Shipment id.
    function cancel(bytes32 shipmentId) external nonReentrant {
        Shipment memory sh = registry.getShipment(shipmentId);
        if (sh.state != State.Registered) revert BadState(sh.state);
        if (msg.sender != identity.payoutOf(sh.exporterIdentity)) revert NotExporter();
        uint256 esc = escrowOf[shipmentId];
        escrowOf[shipmentId] = 0;
        registry.setState(shipmentId, State.Refunded);
        emit Cancelled(shipmentId, msg.sender, esc);
        if (esc != 0) token.safeTransfer(sh.importer, esc);
    }

    /// @notice Open a dispute on a financed shipment not delivered by `verifyDeadline`.
    ///         Importer or any lender.
    /// @param shipmentId Shipment id.
    function openDispute(bytes32 shipmentId) external {
        Shipment memory sh = registry.getShipment(shipmentId);
        if (sh.state != State.Financed) revert BadState(sh.state);
        if (block.timestamp <= sh.verifyDeadline) revert TooEarly();
        if (msg.sender != sh.importer && finance.contributionOf(shipmentId, msg.sender) == 0) revert NotParty();
        emit DisputeOpened(shipmentId, msg.sender);
        registry.setState(shipmentId, State.Disputed);
    }

    /// @notice Resolve a dispute. Arbiter only. `delivered` → settle from escrow if any, else Delivered
    ///         (importer then settles); otherwise escrow returns to the importer and the shipment defaults.
    /// @param shipmentId Shipment id.
    /// @param delivered Arbiter's finding.
    function resolveDispute(bytes32 shipmentId, bool delivered) external nonReentrant {
        if (msg.sender != arbiter) revert NotArbiter();
        Shipment memory sh = registry.getShipment(shipmentId);
        if (sh.state != State.Disputed) revert BadState(sh.state);
        uint256 esc = escrowOf[shipmentId];
        emit DisputeResolved(shipmentId, delivered);
        if (delivered) {
            if (esc == 0) {
                registry.setState(shipmentId, State.Delivered);
                return;
            }
            if (identity.isFrozen(sh.exporterIdentity)) revert IdentityFrozen();
            escrowOf[shipmentId] = 0;
            registry.setState(shipmentId, State.Settled);
            emit Released(shipmentId, esc);
            _distribute(shipmentId, sh, esc);
        } else {
            escrowOf[shipmentId] = 0;
            registry.setState(shipmentId, State.Defaulted);
            emit Defaulted(shipmentId, finance.claimOf(shipmentId).repayment);
            if (esc != 0) token.safeTransfer(sh.importer, esc);
        }
    }

    // ------------------------------------------------------------------ views

    /// @notice Preview the Waterfall for `amount` (lender amounts in contribution order, fee, exporter).
    function previewWaterfall(bytes32 shipmentId, uint256 amount)
        external
        view
        returns (address[] memory lenders, uint256[] memory lenderAmounts, uint256 fee, uint256 exporterAmount)
    {
        fee = amount * feeBps / 10_000;
        Claim memory c = finance.claimOf(shipmentId);
        uint256 paid;
        if (c.funded) {
            uint256[] memory contributions;
            (lenders, contributions) = finance.contributionsOf(shipmentId);
            lenderAmounts = new uint256[](lenders.length);
            for (uint256 i; i < lenders.length; ++i) {
                lenderAmounts[i] = c.repayment * contributions[i] / c.target;
                paid += lenderAmounts[i];
            }
            if (amount < c.repayment + fee) revert Underpaid();
        }
        exporterAmount = amount - fee - paid;
    }

    /// @notice EIP-712 domain separator.
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ------------------------------------------------------------------ internal

    function _pull(
        bytes32 shipmentId,
        Shipment memory sh,
        bytes32 attemptId,
        uint256 validAfter,
        uint256 validBefore,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) internal {
        bytes32 nonce = authorizationNonce(shipmentId, sh.version, sh.importer, sh.amount, attemptId);
        uint256 before = token.balanceOf(address(this));
        IERC3009(address(token)).receiveWithAuthorization(
            sh.importer, address(this), sh.amount, validAfter, validBefore, nonce, v, r, s
        );
        if (token.balanceOf(address(this)) != before + sh.amount) revert PaymentNotReceived();
    }

    /// @dev The Waterfall: lenders pro rata on repayment (floor), fee reserve, exporter gets the rest.
    function _distribute(bytes32 shipmentId, Shipment memory sh, uint256 amount) internal {
        uint256 fee = amount * feeBps / 10_000;
        Claim memory c = finance.claimOf(shipmentId);
        uint256 paid;
        uint256 idx;
        if (c.funded) {
            if (amount < c.repayment + fee) revert Underpaid();
            (address[] memory lenders, uint256[] memory contributions) = finance.contributionsOf(shipmentId);
            for (uint256 i; i < lenders.length; ++i) {
                uint256 pay = c.repayment * contributions[i] / c.target;
                paid += pay;
                _pay(shipmentId, idx++, lenders[i], pay, Kind.Lender);
            }
        }
        _pay(shipmentId, idx++, feeReserve, fee, Kind.FeeReserve);
        _pay(shipmentId, idx, identity.payoutOf(sh.exporterIdentity), amount - fee - paid, Kind.Exporter);
        registry.transferControl(shipmentId, sh.importer);
        emit ControlTransferred(shipmentId, sh.importer);
    }

    function _pay(bytes32 shipmentId, uint256 index, address to, uint256 amount, Kind kind) internal {
        if (amount == 0) return;
        emit Distribution(shipmentId, index, to, amount, kind);
        token.safeTransfer(to, amount);
    }
}
