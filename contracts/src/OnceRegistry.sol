// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IPQVerifier} from "./interfaces/IPQVerifier.sol";
import {State, Document, Shipment, Carrier, IPaymentIdentity} from "./interfaces/IOnce.sol";

/// @title OnceRegistry
/// @notice Registers carrier-signed bills of lading (one per shipment, ever), tracks the shipment
///         lifecycle and holds the BL control token (protocol-level document control, not legal title).
/// @dev Documents need both an ECDSA signature and an ML-DSA-65 signature over the same EIP-712 digest.
contract OnceRegistry is ERC721, EIP712 {
    bytes32 public constant DOCUMENT_TYPEHASH = keccak256(
        "Document(bytes32 carrierId,string blNumber,bytes32 documentHash,bytes32 exporterIdentity,address importer,uint256 amount,uint64 verifyDeadline,uint32 version,uint64 sigDeadline)"
    );
    uint256 public constant MAX_BL_LENGTH = 64;

    /// @notice Protocol admin (carrier onboarding only; cannot move funds).
    address public immutable admin;
    /// @notice Payment identity registry used to resolve the exporter's payout address.
    IPaymentIdentity public immutable identity;
    /// @notice Post-quantum signature verifier.
    IPQVerifier public immutable pqVerifier;

    /// @notice Financing module (set once).
    address public finance;
    /// @notice Settlement module (set once).
    address public settlement;

    mapping(bytes32 => Carrier) internal _carriers;
    mapping(bytes32 => Shipment) internal _shipments;

    event CarrierAdded(bytes32 indexed carrierId, address ecdsaSigner, bytes32 mldsaPkHash);
    event CarrierActiveSet(bytes32 indexed carrierId, bool active);
    event ModulesSet(address finance, address settlement);
    event DocumentRegistered(
        bytes32 indexed shipmentId,
        bytes32 indexed carrierId,
        bytes32 indexed exporterIdentity,
        address importer,
        uint256 amount,
        uint32 version,
        bytes32 documentHash,
        bytes32 ciphertextHash,
        address controller
    );
    event DocumentAmended(bytes32 indexed shipmentId, uint32 version, bytes32 documentHash, bytes32 ciphertextHash);
    event StateChanged(bytes32 indexed shipmentId, State from, State to);

    error NotAdmin();
    error NotModule();
    error ModulesAlreadySet();
    error ZeroAddress();
    error CarrierExists();
    error UnknownCarrier();
    error CarrierInactive();
    error BadBlNumber();
    error SignatureExpired();
    error BadEcdsaSignature();
    error BadPqKey();
    error BadPqSignature();
    error ShipmentExists();
    error UnknownShipment();
    error BadDocument();
    error BadVersion();
    error BadAmendment();
    error BadTransition(State from, State to);
    error BadState(State state);
    error ControlLocked();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    /// @param admin_ Protocol admin.
    /// @param identity_ PaymentIdentity contract.
    /// @param pqVerifier_ ML-DSA-65 verifier adapter.
    constructor(address admin_, address identity_, address pqVerifier_)
        ERC721("ONCE Bill of Lading Control", "ONCEBL")
        EIP712("ONCE Registry", "1")
    {
        if (admin_ == address(0) || identity_ == address(0) || pqVerifier_ == address(0)) revert ZeroAddress();
        admin = admin_;
        identity = IPaymentIdentity(identity_);
        pqVerifier = IPQVerifier(pqVerifier_);
    }

    // ------------------------------------------------------------------ admin

    /// @notice Onboard a carrier.
    /// @param carrierId Carrier identifier.
    /// @param ecdsaSigner Carrier's ECDSA signing address.
    /// @param mldsaPkHash keccak256 of the carrier's ML-DSA-65 public key.
    function addCarrier(bytes32 carrierId, address ecdsaSigner, bytes32 mldsaPkHash) external onlyAdmin {
        if (ecdsaSigner == address(0) || mldsaPkHash == bytes32(0)) revert ZeroAddress();
        if (_carriers[carrierId].exists) revert CarrierExists();
        _carriers[carrierId] = Carrier({ecdsaSigner: ecdsaSigner, active: true, exists: true, mldsaPkHash: mldsaPkHash});
        emit CarrierAdded(carrierId, ecdsaSigner, mldsaPkHash);
    }

    /// @notice Activate or deactivate a carrier.
    /// @param carrierId Carrier identifier.
    /// @param active New status.
    function setCarrierActive(bytes32 carrierId, bool active) external onlyAdmin {
        if (!_carriers[carrierId].exists) revert UnknownCarrier();
        _carriers[carrierId].active = active;
        emit CarrierActiveSet(carrierId, active);
    }

    /// @notice Wire the finance and settlement modules. Callable once.
    /// @param finance_ OnceFinance address.
    /// @param settlement_ OnceSettlement address.
    function setModules(address finance_, address settlement_) external onlyAdmin {
        if (finance != address(0)) revert ModulesAlreadySet();
        if (finance_ == address(0) || settlement_ == address(0)) revert ZeroAddress();
        finance = finance_;
        settlement = settlement_;
        emit ModulesSet(finance_, settlement_);
    }

    // ------------------------------------------------------------------ documents

    /// @notice Shipment id for a carrier and an already-normalised BL number.
    /// @param carrierId Carrier identifier.
    /// @param normalizedBl BL number containing only A–Z and 0–9.
    /// @return The shipment id `keccak256(abi.encode(carrierId, keccak256(bytes(normalizedBl))))`.
    function shipmentIdOf(bytes32 carrierId, string calldata normalizedBl) public pure returns (bytes32) {
        _checkBl(bytes(normalizedBl));
        return keccak256(abi.encode(carrierId, keccak256(bytes(normalizedBl))));
    }

    /// @notice EIP-712 digest of a document; also the ML-DSA message.
    /// @param d The document.
    /// @return The typed-data digest.
    function documentDigest(Document calldata d) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    DOCUMENT_TYPEHASH,
                    d.carrierId,
                    keccak256(bytes(d.blNumber)),
                    d.documentHash,
                    d.exporterIdentity,
                    d.importer,
                    d.amount,
                    d.verifyDeadline,
                    d.version,
                    d.sigDeadline
                )
            )
        );
    }

    /// @notice Register a carrier-signed document; mints the BL control token to the exporter's payout.
    /// @param d Document.
    /// @param ecdsaSig Carrier ECDSA signature over `documentDigest(d)`.
    /// @param mldsaPk Carrier ML-DSA-65 public key (must hash to the pinned hash).
    /// @param mldsaSig Carrier ML-DSA-65 signature over `documentDigest(d)`.
    /// @param ciphertextHash Hash of the Veil ciphertext (unsigned metadata; clients check
    ///        decrypted plaintext against `documentHash`).
    /// @return shipmentId The new shipment id.
    function registerDocument(
        Document calldata d,
        bytes calldata ecdsaSig,
        bytes calldata mldsaPk,
        bytes calldata mldsaSig,
        bytes32 ciphertextHash
    ) external returns (bytes32 shipmentId) {
        shipmentId = shipmentIdOf(d.carrierId, d.blNumber);
        if (_shipments[shipmentId].state != State.None) revert ShipmentExists();
        if (d.importer == address(0) || d.amount == 0 || d.verifyDeadline <= block.timestamp) revert BadDocument();
        _verifySignatures(d, ecdsaSig, mldsaPk, mldsaSig);
        address controller = identity.payoutOf(d.exporterIdentity);
        _store(shipmentId, d, ciphertextHash);
        _emitRegistered(shipmentId, d, ciphertextHash, controller);
        _mint(controller, uint256(shipmentId)); // plain mint: no onERC721Received callback
    }

    function _store(bytes32 shipmentId, Document calldata d, bytes32 ciphertextHash) internal {
        Shipment storage s = _shipments[shipmentId];
        s.state = State.Registered;
        s.version = d.version;
        s.verifyDeadline = d.verifyDeadline;
        s.importer = d.importer;
        s.carrierId = d.carrierId;
        s.exporterIdentity = d.exporterIdentity;
        s.documentHash = d.documentHash;
        s.ciphertextHash = ciphertextHash;
        s.amount = d.amount;
    }

    function _emitRegistered(bytes32 shipmentId, Document calldata d, bytes32 ciphertextHash, address controller)
        internal
    {
        emit DocumentRegistered(
            shipmentId, d.carrierId, d.exporterIdentity, d.importer, d.amount, d.version, d.documentHash, ciphertextHash, controller
        );
        emit StateChanged(shipmentId, State.None, State.Registered);
    }

    /// @notice Amend a document (e.g. a vessel change). Commercial terms (importer, amount,
    ///         exporter identity) cannot change; only document hash, verify deadline and ciphertext.
    /// @param d Amended document with a strictly greater version.
    /// @param ecdsaSig Carrier ECDSA signature.
    /// @param mldsaPk Carrier ML-DSA-65 public key.
    /// @param mldsaSig Carrier ML-DSA-65 signature.
    /// @param ciphertextHash New Veil ciphertext hash.
    function amendDocument(
        Document calldata d,
        bytes calldata ecdsaSig,
        bytes calldata mldsaPk,
        bytes calldata mldsaSig,
        bytes32 ciphertextHash
    ) external {
        bytes32 shipmentId = shipmentIdOf(d.carrierId, d.blNumber);
        Shipment storage s = _shipments[shipmentId];
        if (s.state == State.None) revert UnknownShipment();
        if (s.state != State.Registered && s.state != State.FinancingOpen) revert BadState(s.state);
        if (d.version <= s.version) revert BadVersion();
        if (d.importer != s.importer || d.amount != s.amount || d.exporterIdentity != s.exporterIdentity) {
            revert BadAmendment();
        }
        if (d.verifyDeadline <= block.timestamp) revert BadDocument();
        _verifySignatures(d, ecdsaSig, mldsaPk, mldsaSig);

        s.version = d.version;
        s.documentHash = d.documentHash;
        s.verifyDeadline = d.verifyDeadline;
        s.ciphertextHash = ciphertextHash;
        emit DocumentAmended(shipmentId, d.version, d.documentHash, ciphertextHash);
    }

    // ------------------------------------------------------------------ modules

    /// @notice Move a shipment along an allowed lifecycle edge. Finance and settlement modules only.
    /// @param shipmentId Shipment id.
    /// @param to Target state.
    function setState(bytes32 shipmentId, State to) external {
        State from = _shipments[shipmentId].state;
        bool ok;
        if (msg.sender == finance) {
            ok = (from == State.Registered && to == State.FinancingOpen)
                || (from == State.FinancingOpen && (to == State.Financed || to == State.FinancingExpired));
        } else if (msg.sender == settlement) {
            ok = ((from == State.Registered || from == State.Financed) && to == State.Delivered)
                || (from == State.Delivered && to == State.Settled)
                || ((from == State.Registered || from == State.FinancingExpired) && to == State.Refunded)
                || (from == State.Financed && to == State.Disputed)
                || (
                    from == State.Disputed
                        && (to == State.Settled || to == State.Defaulted || to == State.Delivered)
                );
        } else {
            revert NotModule();
        }
        if (!ok) revert BadTransition(from, to);
        _shipments[shipmentId].state = to;
        emit StateChanged(shipmentId, from, to);
    }

    /// @notice Move BL control at settlement. Settlement module only.
    /// @param shipmentId Shipment id.
    /// @param to New controller (the importer).
    function transferControl(bytes32 shipmentId, address to) external {
        if (msg.sender != settlement) revert NotModule();
        _transfer(_ownerOf(uint256(shipmentId)), to, uint256(shipmentId));
    }

    // ------------------------------------------------------------------ views

    /// @notice Full shipment record.
    function getShipment(bytes32 shipmentId) external view returns (Shipment memory) {
        return _shipments[shipmentId];
    }

    /// @notice Current lifecycle state.
    function stateOf(bytes32 shipmentId) external view returns (State) {
        return _shipments[shipmentId].state;
    }

    /// @notice Carrier record.
    function getCarrier(bytes32 carrierId) external view returns (Carrier memory) {
        return _carriers[carrierId];
    }

    /// @notice Current holder of the BL control token.
    function controllerOf(bytes32 shipmentId) external view returns (address) {
        return ownerOf(uint256(shipmentId));
    }

    /// @notice EIP-712 domain separator of this registry.
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ------------------------------------------------------------------ internal

    function _verifySignatures(
        Document calldata d,
        bytes calldata ecdsaSig,
        bytes calldata mldsaPk,
        bytes calldata mldsaSig
    ) internal view {
        Carrier storage c = _carriers[d.carrierId];
        if (!c.exists) revert UnknownCarrier();
        if (!c.active) revert CarrierInactive();
        if (d.sigDeadline < block.timestamp) revert SignatureExpired();
        bytes32 digest = documentDigest(d);
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, ecdsaSig);
        if (err != ECDSA.RecoverError.NoError || signer != c.ecdsaSigner) revert BadEcdsaSignature();
        if (keccak256(mldsaPk) != c.mldsaPkHash) revert BadPqKey();
        if (!pqVerifier.verify(mldsaPk, abi.encodePacked(digest), mldsaSig)) revert BadPqSignature();
    }

    function _checkBl(bytes memory bl) internal pure {
        uint256 n = bl.length;
        if (n == 0 || n > MAX_BL_LENGTH) revert BadBlNumber();
        for (uint256 i; i < n; ++i) {
            bytes1 ch = bl[i];
            if (!((ch >= 0x30 && ch <= 0x39) || (ch >= 0x41 && ch <= 0x5A))) revert BadBlNumber();
        }
    }

    /// @dev Transfers (not mints) are locked except when the settlement module moves control.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        if (_ownerOf(tokenId) != address(0) && msg.sender != settlement) revert ControlLocked();
        return super._update(to, tokenId, auth);
    }
}
