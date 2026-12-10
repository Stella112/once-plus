// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {OnceRegistry} from "../src/OnceRegistry.sol";
import {PaymentIdentity} from "../src/PaymentIdentity.sol";
import {OnceFinance} from "../src/OnceFinance.sol";
import {OnceSettlement} from "../src/OnceSettlement.sol";
import {IPQVerifier} from "../src/interfaces/IPQVerifier.sol";
import {State, Document, Shipment} from "../src/interfaces/IOnce.sol";
import {MockFiatToken} from "./mocks/MockFiatToken.sol";
import {MockPQVerifier} from "./mocks/MockPQVerifier.sol";

interface ITestToken {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
    function totalSupply() external view returns (uint256);
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function authorizationState(address, bytes32) external view returns (bool);
}

/// @dev Shared fixture: deploys the whole protocol and offers signing helpers.
abstract contract Base is Test {
    bytes32 internal constant RWA_TYPEHASH = keccak256(
        "ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    ITestToken internal token;
    IPQVerifier internal pqv;
    PaymentIdentity internal identity;
    OnceRegistry internal registry;
    OnceFinance internal finance;
    OnceSettlement internal settlement;

    uint256 internal carrierKey = 0xCA11;
    uint256 internal importerKey = 0x1A11;
    uint256 internal lenderAKey = 0xA1;
    address internal carrier;
    address internal importer;
    address internal admin = makeAddr("admin");
    address internal exporter = makeAddr("exporter");
    address internal exporterNew = makeAddr("exporterNew");
    address internal lenderA;
    address internal lenderB = makeAddr("lenderB");
    address internal lenderC = makeAddr("lenderC");
    address internal approver = makeAddr("approver");
    address internal feeReserve = makeAddr("feeReserve");
    address internal stranger = makeAddr("stranger");

    bytes internal carrierPk = bytes("CARRIER-MLDSA-PUBLIC-KEY");
    bytes internal recoveryPk = bytes("RECOVERY-MLDSA-PUBLIC-KEY");
    bytes internal verifierPk = bytes("VERIFIER-MLDSA-PUBLIC-KEY");

    bytes32 internal constant CARRIER_ID = keccak256("CARRIER-1");
    bytes32 internal constant EXP_ID = keccak256("EXPORTER-1");
    uint256 internal constant AMOUNT = 1_000_000; // 1.000000 tUSD8
    uint256 internal constant TARGET = 700_000;
    uint256 internal constant REPAYMENT = 735_000;
    uint256 internal constant FEE_BPS = 100;
    uint64 internal constant DELAY = 60;
    string internal constant BL = "BL4471";
    string internal constant BL_REMEDI = "BL4472";

    function setUp() public virtual {
        vm.warp(1_765_000_000);
        carrier = vm.addr(carrierKey);
        importer = vm.addr(importerKey);
        lenderA = vm.addr(lenderAKey);
        MockFiatToken mock = new MockFiatToken();
        _deploy(address(mock), address(new MockPQVerifier()));
        mock.mint(importer, 10_000_000);
        mock.mint(lenderA, 1_000_000);
        mock.mint(lenderB, 1_000_000);
        mock.mint(lenderC, 1_000_000);
    }

    function _deploy(address token_, address pqv_) internal {
        token = ITestToken(token_);
        pqv = IPQVerifier(pqv_);
        identity = new PaymentIdentity(pqv_, DELAY);
        registry = new OnceRegistry(admin, address(identity), pqv_);
        finance = new OnceFinance(address(registry), address(identity), token_);
        settlement = new OnceSettlement(
            address(registry), address(finance), address(identity), token_, feeReserve, FEE_BPS, admin, pqv_, keccak256(verifierPk)
        );
        vm.startPrank(admin);
        registry.setModules(address(finance), address(settlement));
        registry.addCarrier(CARRIER_ID, carrier, keccak256(carrierPk));
        vm.stopPrank();
        vm.prank(exporter);
        identity.register(EXP_ID, exporter, keccak256(recoveryPk), approver);
    }

    // ---------------------------------------------------------------- signing helpers

    /// @dev Post-quantum signature. Overridden by the fork test to produce real ML-DSA-65.
    function _pqSign(bytes memory pk, bytes32 digest) internal virtual returns (bytes memory) {
        return abi.encodePacked(MockPQVerifier(address(pqv)).sign(pk, abi.encodePacked(digest)));
    }

    function _ecdsa(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _doc(string memory bl, uint256 amount, uint32 version) internal view returns (Document memory d) {
        d = Document({
            carrierId: CARRIER_ID,
            blNumber: bl,
            documentHash: keccak256(abi.encode("canonical-json", bl, version)),
            exporterIdentity: EXP_ID,
            importer: importer,
            amount: amount,
            verifyDeadline: uint64(block.timestamp + 7 days),
            version: version,
            sigDeadline: uint64(block.timestamp + 1 hours)
        });
    }

    function _signDoc(Document memory d) internal returns (bytes memory ecdsaSig, bytes memory pqSig) {
        bytes32 digest = registry.documentDigest(d);
        ecdsaSig = _ecdsa(carrierKey, digest);
        pqSig = _pqSign(carrierPk, digest);
    }

    function _register(Document memory d) internal returns (bytes32 id) {
        (bytes memory e, bytes memory p) = _signDoc(d);
        id = registry.registerDocument(d, e, carrierPk, p, keccak256("ciphertext"));
    }

    function _registerDemo() internal returns (bytes32) {
        return _register(_doc(BL, AMOUNT, 1));
    }

    function _openClaim(bytes32 id) internal {
        vm.prank(exporter);
        finance.openClaim(id, TARGET, REPAYMENT, uint64(block.timestamp + 30 minutes), 10);
    }

    function _contribute(bytes32 id, address lender, uint256 amt) internal {
        vm.startPrank(lender);
        token.approve(address(finance), amt);
        finance.contribute(id, amt);
        vm.stopPrank();
    }

    function _fund(bytes32 id) internal {
        _contribute(id, lenderA, 400_000);
        _contribute(id, lenderB, 200_000);
        _contribute(id, lenderC, 100_000);
    }

    function _deliverySig(bytes32 id, uint64 deadline) internal view returns (bytes memory) {
        return _ecdsa(carrierKey, settlement.deliveryDigest(id, registry.getShipment(id).version, deadline));
    }

    function _deliver(bytes32 id) internal {
        uint64 dl = uint64(block.timestamp + 1 hours);
        settlement.confirmDelivery(id, dl, _deliverySig(id, dl));
    }

    function _auth(uint256 key, bytes32 id, bytes32 attempt, uint256 amount, uint32 version, uint256 va, uint256 vb)
        internal
        view
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        address from = vm.addr(key);
        bytes32 nonce = settlement.authorizationNonce(id, version, from, amount, attempt);
        bytes32 structHash = keccak256(abi.encode(RWA_TYPEHASH, from, address(settlement), amount, va, vb, nonce));
        (v, r, s) = vm.sign(key, keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash)));
    }

    /// @dev Importer authorization args for settle/deposit (compute BEFORE vm.expectRevert).
    function _authArgs(bytes32 id, bytes32 attempt) internal view returns (uint256 vb, uint8 v, bytes32 r, bytes32 s) {
        Shipment memory sh = registry.getShipment(id);
        vb = block.timestamp + 1 hours;
        (v, r, s) = _auth(importerKey, id, attempt, sh.amount, sh.version, 0, vb);
    }

    function _settle(bytes32 id, bytes32 attempt) internal {
        Shipment memory sh = registry.getShipment(id);
        uint256 vb = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _auth(importerKey, id, attempt, sh.amount, sh.version, 0, vb);
        settlement.settle(id, attempt, 0, vb, v, r, s);
    }

    function _deposit(bytes32 id, bytes32 attempt) internal {
        Shipment memory sh = registry.getShipment(id);
        uint256 vb = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _auth(importerKey, id, attempt, sh.amount, sh.version, 0, vb);
        settlement.deposit(id, attempt, 0, vb, v, r, s);
    }

    function _failureSig(bytes32 id, uint64 deadline) internal returns (bytes memory) {
        return _pqSign(verifierPk, settlement.failureDigest(id, registry.getShipment(id).version, deadline));
    }

    function _rerouteSig(address newPayout, uint64 deadline) internal returns (bytes memory) {
        uint64 nonce = identity.identityOf(EXP_ID).nonce;
        return _pqSign(recoveryPk, identity.rerouteDigest(EXP_ID, newPayout, nonce, deadline));
    }
}
