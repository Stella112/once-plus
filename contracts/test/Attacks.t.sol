// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {OnceRegistry} from "../src/OnceRegistry.sol";
import {OnceFinance} from "../src/OnceFinance.sol";
import {OnceSettlement} from "../src/OnceSettlement.sol";
import {PaymentIdentity} from "../src/PaymentIdentity.sol";
import {State, Document, Shipment} from "../src/interfaces/IOnce.sol";
import {MaliciousToken} from "./mocks/MaliciousToken.sol";
import {MockPQVerifier} from "./mocks/MockPQVerifier.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Named attack tests. Each `test_attack_*` must hold for the gate.
contract AttacksTest is Base {
    bytes32 internal id;

    function setUp() public override {
        super.setUp();
        id = _registerDemo();
    }

    // ---------------------------------------------------------------- one claim

    function test_attack_secondClaim() public {
        _openClaim(id);
        vm.prank(exporter);
        vm.expectRevert(abi.encodeWithSelector(OnceFinance.BadState.selector, State.FinancingOpen));
        finance.openClaim(id, 100_000, 110_000, uint64(block.timestamp + 1 hours), 1);
        // still impossible after the first claim expires
        vm.warp(block.timestamp + 30 minutes);
        finance.withdrawExpired(id);
        vm.prank(exporter);
        vm.expectRevert(abi.encodeWithSelector(OnceFinance.BadState.selector, State.FinancingExpired));
        finance.openClaim(id, 100_000, 110_000, uint64(block.timestamp + 1 hours), 1);
    }

    function test_attack_sameBlAlteredVessel() public {
        Document memory d = _doc(BL, AMOUNT, 1);
        d.documentHash = keccak256("same BL, different vessel");
        (bytes memory e, bytes memory p) = _signDoc(d);
        vm.expectRevert(OnceRegistry.ShipmentExists.selector);
        registry.registerDocument(d, e, carrierPk, p, bytes32(0));
    }

    function test_attack_settledShipmentFinancedAgain() public {
        _deliver(id);
        _settle(id, keccak256("a"));
        vm.prank(exporter);
        vm.expectRevert(abi.encodeWithSelector(OnceFinance.BadState.selector, State.Settled));
        finance.openClaim(id, TARGET, REPAYMENT, uint64(block.timestamp + 1 hours), 10);
    }

    // ---------------------------------------------------------------- document signatures

    function test_attack_unregisteredCarrier() public {
        Document memory d = _doc("BL9999", AMOUNT, 1);
        d.carrierId = keccak256("ROGUE-CARRIER");
        (bytes memory e, bytes memory p) = _signDoc(d);
        vm.expectRevert(OnceRegistry.UnknownCarrier.selector);
        registry.registerDocument(d, e, carrierPk, p, bytes32(0));
    }

    function test_attack_forgedEcdsa() public {
        Document memory d = _doc("BL9999", AMOUNT, 1);
        bytes32 digest = registry.documentDigest(d);
        bytes memory forged = _ecdsa(0xBAD, digest);
        bytes memory p = _pqSign(carrierPk, digest);
        vm.expectRevert(OnceRegistry.BadEcdsaSignature.selector);
        registry.registerDocument(d, forged, carrierPk, p, bytes32(0));
    }

    function test_attack_replayWrongChainId() public {
        Document memory d = _doc("BL9999", AMOUNT, 1);
        uint256 realChain = block.chainid;
        vm.chainId(1); // signatures produced for another chain
        (bytes memory e, bytes memory p) = _signDoc(d);
        vm.chainId(realChain);
        vm.expectRevert(OnceRegistry.BadEcdsaSignature.selector);
        registry.registerDocument(d, e, carrierPk, p, bytes32(0));
    }

    function test_attack_replayExpiredDeadline() public {
        Document memory d = _doc("BL9999", AMOUNT, 1);
        (bytes memory e, bytes memory p) = _signDoc(d);
        vm.warp(d.sigDeadline + 1);
        vm.expectRevert(OnceRegistry.SignatureExpired.selector);
        registry.registerDocument(d, e, carrierPk, p, bytes32(0));
    }

    function test_attack_fakeReplacementMldsaKey() public {
        Document memory d = _doc("BL9999", AMOUNT, 1);
        bytes32 digest = registry.documentDigest(d);
        bytes memory e = _ecdsa(carrierKey, digest);
        bytes memory attackerPk = bytes("ATTACKER-MLDSA-PUBLIC-KEY");
        bytes memory attackerSig = _pqSign(attackerPk, digest); // valid under the attacker's key
        vm.expectRevert(OnceRegistry.BadPqKey.selector);
        registry.registerDocument(d, e, attackerPk, attackerSig, bytes32(0));
    }

    // ---------------------------------------------------------------- financing

    function test_attack_contributionsOverTarget() public {
        _openClaim(id);
        _contribute(id, lenderA, 400_000);
        vm.startPrank(lenderB);
        token.approve(address(finance), 400_000);
        vm.expectRevert(OnceFinance.OverTarget.selector);
        finance.contribute(id, 300_001);
        vm.stopPrank();
    }

    function test_attack_expiryRefund() public {
        _openClaim(id);
        _contribute(id, lenderA, 400_000);
        vm.warp(block.timestamp + 30 minutes);
        // no contributions after expiry
        vm.startPrank(lenderB);
        token.approve(address(finance), 1);
        vm.expectRevert(abi.encodeWithSelector(OnceFinance.ClaimExpiredError.selector));
        finance.contribute(id, 1);
        vm.stopPrank();
        // each lender withdraws exactly their own contribution, once
        vm.prank(stranger);
        finance.withdrawExpired(id); // only transitions
        assertEq(token.balanceOf(stranger), 0);
        vm.prank(lenderA);
        finance.withdrawExpired(id);
        vm.prank(lenderA);
        vm.expectRevert(OnceFinance.NothingToWithdraw.selector);
        finance.withdrawExpired(id);
        assertEq(token.balanceOf(lenderA), 1_000_000);
    }

    function test_attack_moreThanMaxContributors() public {
        vm.prank(exporter);
        finance.openClaim(id, TARGET, REPAYMENT, uint64(block.timestamp + 30 minutes), 2);
        _contribute(id, lenderA, 100_000);
        _contribute(id, lenderB, 100_000);
        vm.startPrank(lenderC);
        token.approve(address(finance), 100_000);
        vm.expectRevert(OnceFinance.TooManyContributors.selector);
        finance.contribute(id, 100_000);
        vm.stopPrank();
        _contribute(id, lenderA, 100_000); // existing lender may top up
    }

    function test_attack_blTransferDuringFinancing() public {
        _openClaim(id);
        _contribute(id, lenderA, 100_000);
        vm.startPrank(exporter);
        registry.approve(stranger, uint256(id));
        vm.expectRevert(OnceRegistry.ControlLocked.selector);
        registry.safeTransferFrom(exporter, stranger, uint256(id));
        vm.stopPrank();
        vm.prank(stranger);
        vm.expectRevert(OnceRegistry.ControlLocked.selector);
        registry.transferFrom(exporter, stranger, uint256(id));
        assertEq(registry.controllerOf(id), exporter);
    }

    // ---------------------------------------------------------------- right recipient

    function test_attack_payeeChangeOutsideReroute() public {
        // the operator cannot overwrite the identity; no setter exists
        vm.prank(exporter);
        vm.expectRevert(PaymentIdentity.IdentityExists.selector);
        identity.register(EXP_ID, stranger, keccak256(bytes("x")), stranger);
        vm.prank(stranger);
        vm.expectRevert(PaymentIdentity.IdentityExists.selector);
        identity.register(EXP_ID, stranger, keccak256(bytes("x")), stranger);
        // a Reroute signed by anything other than the pinned recovery key fails
        uint64 dl = uint64(block.timestamp + 1 hours);
        bytes memory fakePk = bytes("ATTACKER-RECOVERY-KEY");
        bytes memory fakeSig = _pqSign(fakePk, identity.rerouteDigest(EXP_ID, stranger, 0, dl));
        vm.expectRevert(PaymentIdentity.BadPqKey.selector);
        identity.requestReroute(EXP_ID, stranger, dl, fakePk, fakeSig);
        assertEq(identity.payoutOf(EXP_ID), exporter);
    }

    function test_attack_rerouteBeforeDelay() public {
        uint64 dl = uint64(block.timestamp + 1 hours);
        identity.requestReroute(EXP_ID, stranger, dl, recoveryPk, _rerouteSig(stranger, dl));
        vm.prank(approver);
        identity.approveReroute(EXP_ID);
        vm.warp(block.timestamp + DELAY - 1);
        vm.expectRevert(PaymentIdentity.DelayNotPassed.selector);
        identity.executeReroute(EXP_ID);
    }

    function test_attack_rerouteWithoutApproval() public {
        uint64 dl = uint64(block.timestamp + 1 hours);
        identity.requestReroute(EXP_ID, stranger, dl, recoveryPk, _rerouteSig(stranger, dl));
        vm.warp(block.timestamp + DELAY + 1);
        vm.expectRevert(PaymentIdentity.NotApproved.selector);
        identity.executeReroute(EXP_ID);
    }

    function test_attack_settlementDuringPendingReroute() public {
        _deliver(id);
        bytes32 id2 = _register(_doc("BL5000", AMOUNT, 1));
        uint64 dl = uint64(block.timestamp + 1 hours);
        identity.requestReroute(EXP_ID, stranger, dl, recoveryPk, _rerouteSig(stranger, dl));
        (uint256 vb, uint8 v, bytes32 r, bytes32 s) = _authArgs(id, keccak256("a"));
        vm.expectRevert(OnceSettlement.IdentityFrozen.selector);
        settlement.settle(id, keccak256("a"), 0, vb, v, r, s);
        // opening financing is blocked while frozen
        vm.prank(exporter);
        vm.expectRevert(PaymentIdentity.IdentityFrozen.selector);
        finance.openClaim(id2, TARGET, REPAYMENT, uint64(block.timestamp + 30 minutes), 10);
        // and so is registering a new document (BL control would mint to a payout being replaced)
        Document memory d3 = _doc("BL5001", AMOUNT, 1);
        (bytes memory e3, bytes memory p3) = _signDoc(d3);
        vm.expectRevert(PaymentIdentity.IdentityFrozen.selector);
        registry.registerDocument(d3, e3, carrierPk, p3, bytes32(0));
    }

    // ---------------------------------------------------------------- one settlement

    function test_attack_wrongImporterSigns() public {
        _deliver(id);
        uint256 vb = block.timestamp + 1 hours;
        // stranger signs an authorization naming the importer as payer
        bytes32 nonce = settlement.authorizationNonce(id, 1, importer, AMOUNT, keccak256("a"));
        bytes32 structHash = keccak256(abi.encode(RWA_TYPEHASH, importer, address(settlement), AMOUNT, 0, vb, nonce));
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(0xBAD, keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash)));
        vm.expectRevert(bytes("ECRecover: invalid signature"));
        settlement.settle(id, keccak256("a"), 0, vb, v, r, s);
        // and an authorization signed by the stranger for their own funds is not the importer's
        (v, r, s) = _auth(0xBAD, id, keccak256("a"), AMOUNT, 1, 0, vb);
        vm.expectRevert(bytes("ECRecover: invalid signature"));
        settlement.settle(id, keccak256("a"), 0, vb, v, r, s);
    }

    function test_attack_expiredAuthorization() public {
        _deliver(id);
        (uint256 vb, uint8 v, bytes32 r, bytes32 s) = _authArgs(id, keccak256("a"));
        vm.warp(vb);
        vm.expectRevert(bytes("FiatTokenV2: authorization is expired"));
        settlement.settle(id, keccak256("a"), 0, vb, v, r, s);
    }

    function test_attack_depositAuthUsedForOtherShipment() public {
        bytes32 other = _register(_doc("BL7777", AMOUNT, 1));
        _deliver(other);
        // authorization produced for a deposit on `id`, replayed as settlement of `other`
        (uint256 vb, uint8 v, bytes32 r, bytes32 s) = _authArgs(id, keccak256("dep"));
        vm.expectRevert(bytes("ECRecover: invalid signature"));
        settlement.settle(other, keccak256("dep"), 0, vb, v, r, s);
    }

    function test_attack_authorizationReplay() public {
        _deliver(id);
        (uint256 vb, uint8 v, bytes32 r, bytes32 s) = _authArgs(id, keccak256("a"));
        settlement.settle(id, keccak256("a"), 0, vb, v, r, s);
        bytes32 nonce = settlement.authorizationNonce(id, 1, importer, AMOUNT, keccak256("a"));
        assertTrue(token.authorizationState(importer, nonce));
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Settled));
        settlement.settle(id, keccak256("a"), 0, vb, v, r, s);
        // nobody else can redeem it directly: tUSD8 requires caller == payee
        (bool ok, bytes memory ret) = address(token).call(
            abi.encodeWithSignature(
                "receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)",
                importer,
                address(settlement),
                AMOUNT,
                0,
                vb,
                nonce,
                v,
                r,
                s
            )
        );
        assertFalse(ok);
        assertGt(ret.length, 0);
    }

    function test_attack_refundWhileFinanced() public {
        _openClaim(id);
        _deposit(id, keccak256("dep"));
        _fund(id);
        uint64 dl = uint64(block.timestamp + 1 hours);
        bytes memory sig = _failureSig(id, dl);
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Financed));
        settlement.refund(id, dl, verifierPk, sig);
        vm.warp(registry.getShipment(id).verifyDeadline + 1);
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Financed));
        settlement.refund(id, 0, "", "");
    }

    function test_attack_doubleSettlement() public {
        _deliver(id);
        _settle(id, keccak256("a"));
        (uint256 vb, uint8 v, bytes32 r, bytes32 s) = _authArgs(id, keccak256("b"));
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Settled));
        settlement.settle(id, keccak256("b"), 0, vb, v, r, s);
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Settled));
        settlement.release(id);
    }

    function test_attack_underpayment() public {
        _openClaim(id);
        _fund(id);
        _deliver(id);
        uint256 vb = block.timestamp + 1 hours;
        // importer signs for less than the document amount; the contract always redeems `amount`
        (uint8 v, bytes32 r, bytes32 s) = _auth(importerKey, id, keccak256("a"), AMOUNT - 1, 1, 0, vb);
        vm.expectRevert(bytes("ECRecover: invalid signature"));
        settlement.settle(id, keccak256("a"), 0, vb, v, r, s);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Delivered));
    }

    function test_attack_reentrancyMaliciousToken() public {
        MaliciousToken evil = new MaliciousToken();
        _deploy(address(evil), address(new MockPQVerifier()));
        evil.mint(importer, 10_000_000);
        evil.mint(lenderA, 1_000_000);
        bytes32 eid = _register(_doc("BL8888", AMOUNT, 1));
        _deliver(eid);

        // during settle's token pull, try to re-enter release()
        evil.arm(address(settlement), abi.encodeCall(OnceSettlement.release, (eid)));
        _settle(eid, keccak256("a"));
        assertTrue(evil.attempted());
        assertFalse(evil.reentrySucceeded());
        assertEq(bytes4(evil.reentryRevertData()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(uint8(registry.stateOf(eid)), uint8(State.Settled));
        assertEq(evil.balanceOf(address(settlement)), 0);

        // during a contribution, try to re-enter withdrawExpired()
        bytes32 fid = _register(_doc("BL8889", AMOUNT, 1));
        _openClaim(fid);
        evil.arm(address(finance), abi.encodeCall(OnceFinance.withdrawExpired, (fid)));
        _contribute(fid, lenderA, 100_000);
        assertFalse(evil.reentrySucceeded());
        assertEq(bytes4(evil.reentryRevertData()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
    }

    function test_attack_cancelFinancedObligationImpossible() public {
        _openClaim(id);
        _fund(id);
        // there is no cancel function; refund (the only escrow exit) reverts for financed shipments
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Financed));
        settlement.refund(id, 0, "", "");
        vm.prank(exporter);
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.Financed));
        settlement.cancel(id);
    }

    function test_attack_cancelWhileClaimOpen() public {

        _openClaim(id);
        vm.prank(exporter);
        vm.expectRevert(abi.encodeWithSelector(OnceSettlement.BadState.selector, State.FinancingOpen));
        settlement.cancel(id);
    }

    function test_attack_cancelByNonExporter() public {

        vm.prank(importer);
        vm.expectRevert(OnceSettlement.NotExporter.selector);
        settlement.cancel(id);
    }

    function test_cancelUnfinancedRefundsEscrow() public {

        _deposit(id, keccak256("cancel-attempt"));
        uint256 before = token.balanceOf(importer);
        vm.prank(exporter);
        settlement.cancel(id);
        assertEq(uint8(registry.stateOf(id)), uint8(State.Refunded));
        assertEq(token.balanceOf(importer), before + registry.getShipment(id).amount);
        assertEq(settlement.escrowOf(id), 0);
        // one claim, ever: a cancelled shipment can never be financed
        vm.prank(exporter);
        vm.expectRevert();
        finance.openClaim(id, TARGET, REPAYMENT, uint64(block.timestamp + 30 minutes), 10);
    }

    function test_contributeRecordsTermsHash() public {

        _openClaim(id);
        bytes32 h = keccak256("lender A ML-DSA-signed terms");
        vm.startPrank(lenderA);
        token.approve(address(finance), 400_000);
        finance.contribute(id, 400_000, h);
        vm.stopPrank();
        assertEq(finance.termsHashOf(id, lenderA), h);
        vm.startPrank(lenderB);
        token.approve(address(finance), 1);
        vm.expectRevert(OnceFinance.BadTerms.selector);
        finance.contribute(id, 1, bytes32(0));
        vm.stopPrank();
    }
}
